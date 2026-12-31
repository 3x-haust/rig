import { call } from '../engine/bridge'
import type { StoreName } from '../engine/contract'
import type { Preset } from '../model/types'
import { USER_SLOTS, factoryKey, bankKey, isStock, isFactory, keyIndex } from '../model/types'
import { normalizePreset } from '../model/ops'
import { homeList } from './presets'
import { DEFAULT_SETTINGS, getState, setState, type AppState, type MidiState, type Settings } from './store'

type Persisted = 'midi' | 'edits' | 'presets' | 'session' | 'settings' | 'favorites' | 'recents'

const writing = new Map<Persisted, Promise<unknown>>()
const timers = new Map<Persisted, number>()

function serialize(name: Persisted, s: AppState): string {
  switch (name) {
    case 'edits':
      return JSON.stringify({ version: 1, edits: s.edits })
    case 'presets': {
      const slots: Record<number, Preset> = {}
      s.user.forEach((p, i) => p && (slots[i] = p))
      return JSON.stringify({ version: 1, slots })
    }
    case 'session':
      return JSON.stringify({
        version: 1,
        factoryVersion: 2,
        cur: s.cur,
        sel: s.sel,
        instrument: s.instrument,
        footMode: s.footMode,
        ui: { layoutV: 4, floor: s.ui.floor, sidebar: s.ui.sidebar, sideWidth: s.ui.sideWidth, presetFilter: s.ui.presetFilter },
        metronome: s.metronome,
      })
    case 'settings':
      return JSON.stringify(s.settings)
    case 'favorites':
      return JSON.stringify({ gear: s.favorites, presets: s.favPresets })
    case 'midi':
      return JSON.stringify({ off: s.midi.off, map: s.midi.map })
    case 'recents':
      return JSON.stringify(s.recents)
  }
}

export function persist(name: Persisted, now = false) {
  clearTimeout(timers.get(name))
  const run = () => {
    timers.delete(name)
    const json = serialize(name, getState())
    const write = (writing.get(name) ?? Promise.resolve()).catch(() => undefined)
      .then(() => call('store_save', { name: name as StoreName, json }))
    writing.set(name, write)
    void write.catch((e) => console.warn('save failed', name, e))
  }
  if (now) run()
  else timers.set(name, window.setTimeout(run, name === 'edits' ? 400 : 250))
}

export function flushAll() {
  for (const name of [...timers.keys()]) persist(name, true)
}

export async function finishSaving() {
  flushAll()
  await Promise.all(writing.values())
}

async function load<T>(name: StoreName): Promise<T | null> {
  try {
    const raw = await call('store_load', { name })
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

// What most keyboards send from these knobs out of the box.
const DEFAULT_MIDI: MidiState['map'] = [
  { cc: 74, target: 'synth:cutoff' },
  { cc: 71, target: 'synth:reso' },
  { cc: 73, target: 'synth:attack' },
  { cc: 72, target: 'synth:release' },
]

export function mergeSettings(raw: Partial<Settings> | null): Settings {
  return { ...DEFAULT_SETTINGS, ...(raw ?? {}), audio: { ...DEFAULT_SETTINGS.audio, ...(raw?.audio ?? {}) } }
}

export async function loadAll(factory: Preset[]) {
  const [presets, edits, session, settings, favorites, recents, midi] = await Promise.all([
    load<{ slots: Record<string, Preset> }>('presets'),
    load<{ edits: Record<string, Preset> }>('edits'),
    load<{ factoryVersion?: number; cur: string; sel: Record<string, string[]>; instrument: AppState['instrument']; footMode: AppState['footMode']; ui: Partial<AppState['ui']>; metronome?: AppState['metronome'] }>('session'),
    load<Partial<Settings>>('settings'),
    load<{ gear: string[]; presets: string[] }>('favorites'),
    load<string[]>('recents'),
    load<Partial<MidiState>>('midi'),
  ])
  const user: (Preset | null)[] = Array(USER_SLOTS).fill(null)
  const firstInstall = !presets?.slots
  if (presets?.slots) for (const [i, p] of Object.entries(presets.slots)) user[Number(i)] = normalizePreset(p)
  const st = mergeSettings(settings)
  const s = getState()
  // Keep all saved banks and unsaved edits. Start the new factory list once for old stock sessions.
  const last = st.openLastPreset ? session?.cur : undefined
  const previous = last && !isFactory(last) ? user[keyIndex(last)] : null
  const initial = session?.instrument ?? 'guitar'
  const oldStock = last && session?.factoryVersion !== 2 && !edits?.edits?.[last]
    && (isFactory(last) || previous?.id === 'u' + keyIndex(last))
  const cur = last && !oldStock ? last : bankKey(initial, 0)
  const current = edits?.edits?.[cur] ?? (isFactory(cur)
    ? factory.find((_, i) => factoryKey(i) === cur)
    : user[keyIndex(cur)])
  const metro = session?.metronome ?? s.metronome
  const synced = current?.post?.some(b => b.beat) || isStock(cur)
  const savedUi = session?.ui
  setState({
    midi: { ...s.midi, off: midi?.off ?? [], map: midi?.map ?? DEFAULT_MIDI },
    user,
    edits: Object.fromEntries(Object.entries(edits?.edits ?? {}).map(([k, p]) => [k, normalizePreset(p)])),
    cur,
    sel: session?.sel ?? {},
    instrument: current?.instrument ?? initial,
    footMode: session?.footMode ?? 'stomp',
    favorites: favorites?.gear ?? [],
    favPresets: favorites?.presets ?? [],
    recents: recents ?? [],
    settings: st,
    ui: {
      ...s.ui, layoutV: 4, sideTab: 'presets',
      floor: savedUi?.floor ?? false,
      sidebar: savedUi?.layoutV ? savedUi.sidebar ?? true : true,
      sideWidth: savedUi?.layoutV === 4 ? savedUi.sideWidth ?? 240 : 240,
      presetFilter: savedUi?.layoutV === 4 && (savedUi.presetFilter === 'fav' || savedUi.presetFilter === 'factory')
        ? savedUi.presetFilter : homeList({ user, edits: edits?.edits ?? {} }, current?.instrument ?? initial),
      presetSearch: '',
    },
    metronome: { ...metro, bpm: synced && current ? current.tempo : metro.bpm, on: false },
  })
  return { firstInstall }
}
