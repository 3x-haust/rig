// The one place that turns a UI block (catalog gear + knob values + chosen sound) into engine blocks.
// If the circuit mapping moves into Rust, only this file changes.
//
// Layout sent to rig-audio:
// - circuit pedal:  Dsp{ family }, params[i] = value of pedalParams(p).params[i] in its own units (0–10, dB, index)
// - capture/model:  Model{ path }, params[i] = conditioning input i in 0–1 (GuitarML DRIVE/TONE …)
// - amp:            Model{ path } for the amp capture
//                   + "<id>:in"   Dsp{ family: 'gain' }       params [dB]            at the end of pre (GAIN on unconditioned captures, 입력)
//                   + "<id>:gate" Dsp{ family: 'noise-gate' } params [threshold 0–10] at the end of pre (게이트 > 0)
//                   + "<id>:tone" Dsp{ family: 'amp-tone' }   params [bass, mid, treble, presence, master] 0–10, first in post
//                     (EQ and the cab IR are both linear, so after the cab sounds the same as between amp and cab)
// - cab:            Ir{ path }, params [lowcutHz, highcutHz, levelDb, mix, micEdgePercent, micDistanceCm, micAngleDegrees, micModel, mic2LevelDb, mic2Model, mic2EdgePercent, mic2DistanceCm, mic2AngleDegrees]
// - capture file:   Model{ path } (+ "<id>:in" gain, "<id>:eq" Dsp{ family: 'tone3' } params [bassDb, midDb, trebleDb, outDb])
// - library/TONE3000 capture (pedal or amp): + "<id>:cal" Dsp{ family: 'gain' } params [dB] right after it, the
//                   capture's level trim from calibration.json (the web app's capture trim)
// Synthetic blocks are left out while their knobs sit at neutral.

import { PEDAL_BY_ID, SOUND_BY_ID, libraryUrls, type CatalogSound } from '../gear/catalog'
import { familyOf, pedalParams } from '../gear/params'
import { levelTaper } from '../gear/taper'
import type { ParamDef } from '../gear/types'
import { pedalSpec, type PedalSpec } from './pedalSpec'
import { blockParams, gearInfo } from '../gear/model'
import { INSTRUMENT, layerValue } from '../keys/instruments'
import type { Block, Layer, Preset } from '../model/types'
import type { BlockSpec, ChainSpec, KeysLayer, ModelInfo } from './contract'
import { call } from './bridge'
import calibration from '../data/calibration.json'

const CAL = calibration as { capture: Record<string, number>; captureDefault: number }

/** Level trim for a library or TONE3000 capture, so each sits at its family's calibrated loudness. */
export function captureTrimDb(b: Block): number | null {
  const s = b.sound
  if (!s || (s.type !== 'capture' && s.type !== 't3k')) return null
  return s.type === 'capture' ? (CAL.capture[s.id] ?? CAL.captureDefault) : CAL.captureDefault
}

const trimBlock = (b: Block): BlockSpec[] => {
  const db = captureTrimDb(b)
  return db === null || db === 0 ? [] : [{ id: `${b.id}:cal`, kind: 'dsp', family: 'gain', params: [db], enabled: b.on }]
}

export type PathState = { path: string } | { loading: true } | { error: string }

const paths = new Map<string, PathState>()
const listeners = new Set<() => void>()
export const onPaths = (f: () => void) => {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}

function relOfSound(s: CatalogSound) {
  if (s.path) return s.path
  const ext = s.kind === 'ir' ? 'wav' : s.kind === 'nam' ? 'nam' : 'json'
  return `sounds/${s.kind}/${s.id}.${ext}`
}

export function fetchSound(key: string, urls: string[], rel: string, headers?: Record<string, string>): PathState {
  const hit = paths.get(key)
  if (hit) return hit
  paths.set(key, { loading: true })
  call('library_fetch', { urls, rel, headers: headers ?? null })
    .then((path) => paths.set(key, { path }))
    .catch((e) => paths.set(key, { error: String(e) }))
    .finally(() => listeners.forEach((f) => f()))
  return { loading: true }
}

export function retrySound(b: Block) {
  if (b.sound?.type === 'capture') paths.delete('lib:' + b.sound.id)
  if (b.ir) paths.delete('lib:' + b.ir)
}

function catalogPath(id: string): PathState {
  const s = SOUND_BY_ID.get(id)
  if (!s) return { error: '목록에 없는 소리예요' }
  const urls = s.path ? libraryUrls(s.path) : s.url ? [s.url] : []
  if (!urls.length) return { error: '받을 수 없는 소리예요' }
  return fetchSound(`lib:${id}`, urls, relOfSound(s))
}

export function soundPath(b: Block): PathState | null {
  const s = b.sound
  if (!s || s.type === 'circuit') return null
  if (s.type === 'capture') return catalogPath(s.id)
  if (s.type === 'file') return { path: s.path }
  if (s.path) return { path: s.path }
  return paths.get(`t3k:${s.modelId}`) ?? { loading: true }
}

export function irPath(b: Block): PathState | null {
  if (!b.ir) return null
  if (b.ir.startsWith('file:')) return { path: b.ir.slice(5).split('|')[0] }
  return catalogPath(b.ir)
}

const t01 = (v: number) => Math.min(1, Math.max(0, v / 10))

function conditioning(b: Block, info?: ModelInfo | null): number[] {
  const bp = blockParams(b, info)
  const names = info?.params.map((p) => p.name.toLowerCase()) ?? (b.sound?.type === 'capture' ? (SOUND_BY_ID.get(b.sound.id)?.conditioning ?? []).map((n) => n.toLowerCase()) : [])
  if (!names.length) return []
  const g = gearInfo(b.gear)
  if (g?.kind === 'box') return names.map((_, i) => t01(b.values[`m${i}`] ?? 5))
  return names.map((n) => {
    const d = bp.defs.find((x) => (bp.roles[x.id] ?? x.id) === n || x.id === n || x.label.toLowerCase() === n || (n === 'drive' && bp.roles[x.id] === 'gain') || (n === 'gain' && bp.roles[x.id] === 'gain'))
    return d ? t01(((b.values[d.id] ?? d.default) - d.min) / ((d.max - d.min) / 10)) : 0.5
  })
}

const keysLayer = (l: Layer): KeysLayer => ({
  id: l.id,
  instrument: l.kind,
  params: INSTRUMENT[l.kind].params.map((d) => layerValue(l, d)),
  on: l.on,
  lo: l.lo,
  hi: l.hi,
  transpose: l.transpose,
  levelDb: l.level,
  pan: l.pan / 10,
  sustain: l.sustain,
})

export interface Resolved {
  spec: ChainSpec
  pending: string[]
  failed: Record<string, string>
}

const neutral = (v: number | undefined, at: number) => v === undefined || Math.abs(v - at) < 1e-6

let legacy: Record<string, ParamDef[]> = {}
const specs = new Map<string, PedalSpec>()

export function setLegacyParams(m: Record<string, ParamDef[]>) {
  legacy = m
  specs.clear()
}

function specOf(id: string) {
  let s = specs.get(id)
  if (!s) {
    const p = PEDAL_BY_ID.get(id)
    if (!p) return null
    s = pedalSpec(p, (model) => legacy[model])
    specs.set(id, s)
  }
  return s
}

function conditioningNames(b: Block, info?: ModelInfo | null): string[] {
  if (info?.params.length) return info.params.map((p) => p.name.toLowerCase())
  return b.sound?.type === 'capture' ? (SOUND_BY_ID.get(b.sound.id)?.conditioning ?? []).map((n) => n.toLowerCase()) : []
}

/** A catalog pedal or amp played by its capture, with the controls the capture is not conditioned on acting around it. */
function capturePedal(b: Block, path: string, info?: ModelInfo | null): BlockSpec | null {
  const p = PEDAL_BY_ID.get(b.gear)
  const pedal = specOf(b.gear)
  if (!p || !pedal) return null
  const defs = pedalParams(p).params
  return {
    id: b.id,
    kind: 'dsp',
    family: familyOf(p),
    pedal: { ...pedal, capture: { path, conditioning: conditioningNames(b, info) } },
    params: defs.map((d) => b.values[d.id] ?? d.default),
    enabled: b.on,
  }
}

function circuit(b: Block): BlockSpec | null {
  const p = PEDAL_BY_ID.get(b.gear)
  const pedal = specOf(b.gear)
  if (!p || !pedal) return null
  const defs = pedalParams(p).params
  return { id: b.id, kind: 'dsp', family: familyOf(p), pedal, params: defs.map((d) => b.values[d.id] ?? d.default), enabled: b.on }
}

const knobDb = (v: number, per = 2.4) => (v - 5) * per

export function resolveChain(p: Preset, inputGainDb: number, masterDb: number, infos: Record<string, ModelInfo | undefined>): Resolved {
  const pending: string[] = []
  const failed: Record<string, string> = {}
  const pre: BlockSpec[] = []
  const post: BlockSpec[] = []

  const pathOf = (b: Block): string | null => {
    const st = soundPath(b)
    if (!st) return null
    if ('loading' in st) {
      pending.push(b.id)
      return null
    }
    if ('error' in st) {
      failed[b.id] = st.error
      return null
    }
    return st.path
  }

  const modelOf = (b: Block): BlockSpec | null => {
    const path = pathOf(b)
    if (!path) return null
    return { id: b.id, kind: 'model', path, params: conditioning(b, infos[b.id]), enabled: b.on }
  }

  const aroundOf = (b: Block): BlockSpec | null => {
    const path = pathOf(b)
    return path ? capturePedal(b, path, infos[b.id]) : null
  }

  const stomp = (b: Block): BlockSpec[] => {
    const g = gearInfo(b.gear)
    if (!g) {
      pending.push(b.id)
      return []
    }
    if (g.kind === 'box') return boxBlocks(b)
    const viaModel = b.sound && b.sound.type !== 'circuit'
    const spec = viaModel ? aroundOf(b) : circuit(b)
    if (!spec) return []
    return viaModel ? [spec, ...trimBlock(b)] : [spec]
  }

  const boxBlocks = (b: Block): BlockSpec[] => {
    const m = modelOf(b)
    if (!m) return []
    const out: BlockSpec[] = []
    const input = b.values.x_input ?? 0
    if (!neutral(input, 0)) out.push({ id: `${b.id}:in`, kind: 'dsp', family: 'gain', params: [input], enabled: b.on })
    out.push(m)
    const eq = [b.values.x_bass ?? 0, b.values.x_mid ?? 0, b.values.x_treble ?? 0, b.values.x_output ?? 0]
    if (eq.some((v) => !neutral(v, 0))) out.push({ id: `${b.id}:eq`, kind: 'dsp', family: 'amp-eq', params: [eq[0], eq[1], eq[2], 0, 10 ** (eq[3] / 20)], enabled: b.on })
    return out
  }

  for (const b of p.pre) pre.push(...stomp(b))
  if (p.layers) {
    for (const b of p.post) post.push(...stomp(b))
    return { spec: { keys: { layers: p.layers.map(keysLayer) }, inputGainDb, pre, amp: null, cab: null, post, masterDb: masterDb + p.volume }, pending, failed }
  }

  let amp: BlockSpec | null = null
  {
    const b = p.amp
    const g = gearInfo(b.gear)
    if (g?.kind === 'box') {
      const blocks = boxBlocks(b)
      amp = blocks.find((x) => x.id === b.id) ?? null
      pre.push(...blocks.filter((x) => x.id === `${b.id}:in`))
      post.unshift(...blocks.filter((x) => x.id === `${b.id}:eq`))
    } else if (g && blockParams(b).photo) {
      amp = aroundOf(b)
      if (amp && b.sound?.type !== 'circuit') post.unshift(...trimBlock(b))
      const gate = b.values.x_gate ?? 0
      if (gate > 0) pre.push({ id: `${b.id}:gate`, kind: 'dsp', family: 'noise-gate', params: [-90 + gate * 6], enabled: b.on })
      const input = b.values.x_input ?? 0
      if (!neutral(input, 0)) pre.push({ id: `${b.id}:in`, kind: 'dsp', family: 'gain', params: [input], enabled: b.on })
    } else if (g) {
      amp = modelOf(b)
      if (amp) post.unshift(...trimBlock(b))
      const bp = blockParams(b, infos[b.id])
      const role = (r: string) => bp.defs.find((d) => (bp.roles[d.id] ?? d.id) === r)
      const val = (r: string, def: number) => {
        const d = role(r)
        return d ? ((b.values[d.id] ?? d.default) - d.min) * (10 / (d.max - d.min || 1)) : def
      }
      const conditioned = (infos[b.id]?.params.length ?? 0) > 0
      const gainDb = (conditioned ? 0 : (val('gain', 5) - 5) * 2.4) + (b.values.x_input ?? 0)
      const gate = b.values.x_gate ?? 0
      if (gate > 0) pre.push({ id: `${b.id}:gate`, kind: 'dsp', family: 'noise-gate', params: [-90 + gate * 6], enabled: b.on })
      if (!neutral(gainDb, 0)) pre.push({ id: `${b.id}:in`, kind: 'dsp', family: 'gain', params: [gainDb], enabled: b.on })
      const tone = [val('bass', 5), val('mid', 5), val('treble', 5), val('presence', 5), val('master', 6)]
      if (tone.some((v, i) => !neutral(v, i === 4 ? 6 : 5)))
        post.unshift({ id: `${b.id}:tone`, kind: 'dsp', family: 'amp-eq', params: [knobDb(tone[0]), knobDb(tone[1]), knobDb(tone[2]), knobDb(tone[3], 2), levelTaper(tone[4] / 10) / levelTaper(0.6)], enabled: b.on })
    } else pending.push(b.id)
  }

  let cab: BlockSpec | null = null
  {
    const b = p.cab
    const st = irPath(b)
    if (st && 'path' in st) {
      cab = { id: b.id, kind: 'ir', path: st.path, params: cabParams(b.values), enabled: b.on }
    } else if (st && 'loading' in st) pending.push(b.id)
    else if (st && 'error' in st) failed[b.id] = st.error
  }

  for (const b of p.post) post.push(...stomp(b))

  const match = p.referenceTone
  if (match) {
    post.push({ id: 'reference:tone', kind: 'dsp', family: match.bassEq === true ? 'reference-bass-eq' : 'reference-eq', params: [...match.bandsDb, match.outputDb], enabled: true })
    inputGainDb += match.inputDb
  }
  return { spec: { inputGainDb, pre, amp, cab, post, masterDb: masterDb + p.volume }, pending, failed }
}

export function prefetchT3k(modelId: number, modelUrl: string, ext: string, token: string) {
  return fetchSound(`t3k:${modelId}`, [modelUrl], `t3k/${modelId}.${ext}`, { Authorization: `Bearer ${token}` })
}

export function cabParams(v: Record<string, number>) {
  const two = (v.mic2On ?? 0) >= 0.5
  return [
    v.lowcut ?? 80, v.highcut ?? 8000, v.level ?? 0, 1,
    Math.abs(v.micX ?? 0), v.micCm ?? 2, v.micAngle ?? 0, v.micModel ?? 0,
    two ? (v.mic2Level ?? 0) : -60, v.mic2Model ?? 3, Math.abs(v.mic2X ?? 35), v.mic2Cm ?? 4, v.mic2Angle ?? 0,
  ]
}
