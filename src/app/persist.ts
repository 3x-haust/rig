import { call } from '../engine/bridge'
import type { StoreName } from '../engine/contract'
import type { Preset } from '../model/types'
import { USER_SLOTS } from '../model/types'
import { normalizePreset } from '../model/ops'
import { DEFAULT_SETTINGS, getState, setState, type AppState, type Settings } from './store'

type Persisted = 'edits' | 'presets' | 'session' | 'settings' | 'favorites' | 'recents'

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
        cur: s.cur,
        sel: s.sel,
        instrument: s.instrument,
        footMode: s.footMode,
        ui: { layoutV: 2, floor: s.ui.floor, sidebar: s.ui.sidebar, sideTab: s.ui.sideTab, sideWidth: s.ui.sideWidth, split: s.ui.split, search: s.ui.search, browseSub: s.ui.browseSub, chips: s.ui.chips, browseInstrument: s.ui.browseInstrument, sort: s.ui.sort, presetFilter: s.ui.presetFilter },
        metronome: s.metronome,
      })
    case 'settings':
      return JSON.stringify(s.settings)
    case 'favorites':
      return JSON.stringify({ gear: s.favorites, presets: s.favPresets })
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

export function mergeSettings(raw: Partial<Settings> | null): Settings {
  return { ...DEFAULT_SETTINGS, ...(raw ?? {}), audio: { ...DEFAULT_SETTINGS.audio, ...(raw?.audio ?? {}) } }
}

export async function loadAll(factory: Preset[]) {
  const [presets, edits, session, settings, favorites, recents] = await Promise.all([
    load<{ slots: Record<string, Preset> }>('presets'),
    load<{ edits: Record<string, Preset> }>('edits'),
    load<{ cur: string; sel: Record<string, string[]>; instrument: 'guitar' | 'bass'; footMode: AppState['footMode']; ui: Partial<AppState['ui']>; metronome?: AppState['metronome'] }>('session'),
    load<Partial<Settings>>('settings'),
    load<{ gear: string[]; presets: string[] }>('favorites'),
    load<string[]>('recents'),
  ])
  const user: (Preset | null)[] = Array(USER_SLOTS).fill(null)
  let firstInstall = false
  if (presets?.slots) for (const [i, p] of Object.entries(presets.slots)) user[Number(i)] = normalizePreset(p)
  else {
    firstInstall = true
    factory.forEach((p, i) => (user[i] = structuredClone({ ...p, id: `u${i}` })))
  }
  const st = mergeSettings(settings)
  const s = getState()
  setState({
    user,
    edits: Object.fromEntries(Object.entries(edits?.edits ?? {}).map(([k, p]) => [k, normalizePreset(p)])),
    cur: st.openLastPreset && session?.cur ? session.cur : 'u:0',
    sel: session?.sel ?? {},
    instrument: session?.instrument ?? 'guitar',
    footMode: session?.footMode ?? 'stomp',
    favorites: favorites?.gear ?? [],
    favPresets: favorites?.presets ?? ['u:1', 'u:6'],
    recents: recents ?? [],
    settings: st,
    ui: { ...s.ui, ...(session?.ui?.layoutV === 2 ? session.ui : { ...(session?.ui ?? {}), sidebar: false, split: null, layoutV: 2 }) },
    metronome: session?.metronome ? { ...session.metronome, on: false } : s.metronome,
  })
  if (firstInstall) persist('presets', true)
  return { firstInstall }
}
