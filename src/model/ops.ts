import { PEDAL_BY_ID, SOUNDS, SOUND_BY_ID, defaultCapture } from '../gear/catalog'
import { blockParams, defaultIr, defaultSound, defaultValues, gearInfo } from '../gear/model'
import { fromT, toT } from '../gear/format'
import type { Block, Instrument, KeyKind, Layer, Preset, SoundRef, Zone } from './types'
import { MAX_LAYERS, MAX_POST, MAX_PRE } from './types'

export const uid = () => Math.random().toString(36).slice(2, 10)

const VOICING_CAPTURE: Record<string, string> = {
  'clean-american': 'proteus-tonelibrary-princetonamp-clean',
  tweed: 'proteus-tonelibrary-bluesjramp-volknob',
  'british-chime': 'nam-phillipe-p-voxac15-jonar1',
  'british-crunch': 'aidax-marshall-jvm410h-crunch',
  'hot-rod': 'proteus-tonelibrary-friedmansmallbox-gainknob',
  'high-gain-modern': 'nam-helga-b-5150-blockletter-boosted',
  dumble: 'proteus-tonelibrary-dumblekit-lowg-directout',
  'boutique-clean': 'proteus-tonelibrary-matchlesssc30-ch1-directout',
  'bass-tube': 'nam-worldsbestbasstone-bassmodel',
  'bass-solid-state': 'nam-worldsbestbasstone-bassmodel',
  'bass-modern': 'nam-worldsbestbasstone-bassmodel',
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1)

export function ampSound(gearId: string): SoundRef | undefined {
  const p = PEDAL_BY_ID.get(gearId)
  if (!p || p.kind !== 'amp') return undefined
  const own = defaultCapture(p)
  if (own && own.kind !== 'ir') return { type: 'capture', id: own.id }
  const brand = p.brand.toLowerCase()
  const mine = words(p.name)
  let best: { id: string; score: number } | null = null
  for (const s of SOUNDS) {
    if ((s.gear !== 'amp' && s.gear !== 'bass') || s.manual || (!s.path && !s.url)) continue
    let score = s.brand?.toLowerCase() === brand ? 10 : 0
    const theirs = words(`${s.model ?? ''}`)
    for (const w of mine) if (theirs.includes(w)) score += 3
    if (score >= 10 && (!best || score > best.score)) best = { id: s.id, score }
  }
  if (best) return { type: 'capture', id: best.id }
  const v = VOICING_CAPTURE[p.subcategory ?? ''] ?? (p.instrument === 'bass' ? VOICING_CAPTURE['bass-tube'] : VOICING_CAPTURE['clean-american'])
  return SOUND_BY_ID.has(v) ? { type: 'capture', id: v } : undefined
}

export function makeBlock(gear: string, values: Record<string, number> = {}, on = true, sound?: SoundRef): Block {
  const g = gearInfo(gear)
  const snd = sound ?? (g?.kind === 'amp' ? ampSound(gear) : defaultSound(gear))
  const b: Block = { id: uid(), gear, on, values: {}, sound: snd }
  b.values = { ...defaultValues(b), ...values }
  if (g?.kind === 'cab') b.ir = defaultIr(gear)
  return b
}

export function carryValues(from: Block, to: Block): Record<string, number> {
  const a = blockParams(from)
  const b = blockParams(to)
  const out = { ...to.values }
  const used = new Set<string>()
  for (const d of b.defs) {
    const role = b.roles[d.id] ?? d.id
    const src = a.defs.find((x) => !used.has(x.id) && (a.roles[x.id] ?? x.id) === role && (x.kind ?? 'knob') === (d.kind ?? 'knob'))
    if (!src) continue
    used.add(src.id)
    const v = from.values[src.id] ?? src.default
    out[d.id] = d.unit && d.unit === src.unit ? Math.min(d.max, Math.max(d.min, v)) : fromT(d, toT(src, v))
  }
  return out
}

export function replaceGear(b: Block, gear: string, sound?: SoundRef): Block {
  const fresh = makeBlock(gear, {}, b.on, sound)
  return { ...fresh, id: b.id, values: carryValues(b, fresh) }
}

export const zoneList = (p: Preset, z: Zone) => (z === 'pre' ? p.pre : p.post)
export const zoneMax = (z: Zone) => (z === 'pre' ? MAX_PRE : MAX_POST)

export function insertBlock(p: Preset, z: Zone, at: number, b: Block): Preset {
  const list = [...zoneList(p, z)]
  if (list.length >= zoneMax(z)) return p
  list.splice(Math.max(0, Math.min(at, list.length)), 0, b)
  return z === 'pre' ? { ...p, pre: list } : { ...p, post: list }
}

export function removeBlocks(p: Preset, ids: string[]): Preset {
  const gone = new Set(ids)
  return {
    ...p,
    pre: p.pre.filter((b) => !gone.has(b.id)),
    post: p.post.filter((b) => !gone.has(b.id)),
    stomps: p.stomps.map((s) => (s ? s.filter((x) => !gone.has(x)) : s)).map((s) => (s && s.length ? s : null)),
  }
}

export function moveBlock(p: Preset, id: string, z: Zone, at: number): Preset {
  const b = [...p.pre, ...p.post].find((x) => x.id === id)
  if (!b) return p
  const fromZone: Zone = p.pre.some((x) => x.id === id) ? 'pre' : 'post'
  const fromIdx = zoneList(p, fromZone).indexOf(b)
  let target = at
  if (fromZone === z && fromIdx < at) target--
  const without = { ...p, pre: p.pre.filter((x) => x.id !== id), post: p.post.filter((x) => x.id !== id) }
  if (fromZone !== z && zoneList(without, z).length >= zoneMax(z)) return p
  return insertBlock(without, z, target, b)
}

export function mapBlock(p: Preset, id: string, f: (b: Block) => Block): Preset {
  if (p.amp.id === id) return { ...p, amp: f(p.amp) }
  if (p.cab.id === id) return { ...p, cab: f(p.cab) }
  return { ...p, pre: p.pre.map((b) => (b.id === id ? f(b) : b)), post: p.post.map((b) => (b.id === id ? f(b) : b)) }
}

export function cloneBlock(b: Block): Block {
  return { ...structuredClone(b), id: uid() }
}

export function autoStomps(p: Preset): (string[] | null)[] {
  const ids = [...p.pre, ...p.post].slice(0, 6).map((b) => [b.id])
  return Array.from({ length: 6 }, (_, i) => ids[i] ?? null)
}

const KINDS: KeyKind[] = ['piano', 'epiano', 'organ', 'synth']

export function makeLayer(kind: KeyKind, values: Record<string, number> = {}): Layer {
  return { id: uid(), kind, on: true, lo: 0, hi: 127, transpose: 0, level: 0, pan: 0, sustain: true, values }
}

export const mapLayer = (p: Preset, id: string, f: (l: Layer) => Layer): Preset => (p.layers ? { ...p, layers: p.layers.map((l) => (l.id === id ? f(l) : l)) } : p)

function normalizeLayers(raw: unknown): Layer[] {
  const num = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def)
  const layers = (Array.isArray(raw) ? (raw as Partial<Layer>[]) : []).filter((l) => l && KINDS.includes(l.kind!)).slice(0, MAX_LAYERS).map((l): Layer => {
    const [a, b] = [Math.round(num(l.lo, 0, 127, 0)), Math.round(num(l.hi, 0, 127, 127))]
    return {
      id: typeof l.id === 'string' ? l.id : uid(),
      kind: l.kind!,
      on: l.on !== false,
      lo: Math.min(a, b),
      hi: Math.max(a, b),
      transpose: Math.round(num(l.transpose, -36, 36, 0)),
      level: num(l.level, -40, 6, 0),
      pan: num(l.pan, -10, 10, 0),
      sustain: l.sustain !== false,
      values: Object.fromEntries(Object.entries(l.values ?? {}).filter(([, v]) => Number.isFinite(v))),
    }
  })
  return layers.length ? layers : [makeLayer('piano')]
}

const silent = (id: string, gear: string): Block => ({ id, gear, on: false, values: {} })

export function blankPreset(instrument: Instrument, name = instrument === 'bass' ? 'NEW BASS' : 'NEW PRESET'): Preset {
  if (instrument === 'keys') return normalizePreset({ name, instrument })
  const amp = makeBlock(instrument === 'bass' ? 'amp:ampeg-svt-vr' : 'amp:fender-65-deluxe-reverb')
  const cab = makeBlock(instrument === 'bass' ? 'cab:ampeg-svt-810e' : 'cab:two-rock-212')
  return { id: uid(), name, instrument, pre: [], amp, cab, post: [], volume: 0, tempo: 120, scenes: Array(6).fill(null), sceneNames: Array(6).fill(null), scene: null, stomps: Array(6).fill(null), stompNames: Array(6).fill(null), momentary: Array(6).fill(false) }
}

export function normalizePreset(p: Partial<Preset> & Pick<Preset, 'name'>): Preset {
  const six = <T,>(a: T[] | undefined, fill: T) => Array.from({ length: 6 }, (_, i) => a?.[i] ?? fill)
  const keys = p.instrument === 'keys'
  if (!keys && (!p.amp || !p.cab)) throw new Error('앰프나 캐비닛이 없는 프리셋이에요')
  const base: Preset = {
    ...(keys ? { layers: normalizeLayers(p.layers) } : {}),
    id: p.id ?? uid(),
    name: p.name,
    instrument: p.instrument ?? 'guitar',
    pre: p.pre ?? [],
    amp: p.amp ?? silent('amp', 'amp:fender-65-deluxe-reverb'),
    cab: p.cab ?? silent('cab', 'cab:two-rock-212'),
    post: p.post ?? [],
    volume: p.volume ?? 0,
    tempo: p.tempo ?? 120,
    scenes: six(p.scenes, null),
    sceneNames: six(p.sceneNames, null),
    scene: p.scene ?? null,
    stomps: six(p.stomps, null),
    stompNames: six(p.stompNames, null),
    momentary: six(p.momentary, false),
    fav: p.fav,
    ...(p.referenceTone && Array.isArray(p.referenceTone.bandsDb) && p.referenceTone.bandsDb.length === 7
      && p.referenceTone.bandsDb.every((v) => Number.isFinite(v) && Math.abs(v) <= 9)
      && Number.isFinite(p.referenceTone.inputDb) && Math.abs(p.referenceTone.inputDb) <= 9
      && Number.isFinite(p.referenceTone.outputDb) && Math.abs(p.referenceTone.outputDb) <= 12
      ? { referenceTone: p.referenceTone } : {}),
  }
  if (!p.stomps) base.stomps = autoStomps(base)
  return base
}

export function fillStomps(p: Preset, id: string) {
  const i = p.stomps.findIndex((x) => !x)
  if (i < 0 || p.stomps.some((x) => x?.includes(id))) return p.stomps
  const next = [...p.stomps]
  next[i] = [id]
  return next
}
