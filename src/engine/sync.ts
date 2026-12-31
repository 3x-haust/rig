import { soon } from './soon'
import type { Preset } from '../model/types'
import type { BlockSpec, ChainSpec, ModelInfo } from './contract'
import { call } from './bridge'
import { onPaths, resolveChain } from './resolve'
import { currentPreset, getState, listen, playingPreset, setEngine } from '../app/store'
import { onGear } from '../gear/catalog'

let last: ChainSpec | null = null
let lastShape = ''
let lastPreset: unknown = null
let lastIn = NaN
let lastMaster = NaN
let queued = false
let busy = false
let again = false
const infos: Record<string, ModelInfo | undefined> = {}

const shapeOf = (s: ChainSpec) =>
  JSON.stringify(s.keys?.layers.map((l) => [l.id, l.instrument]) ?? null) +
  JSON.stringify([...s.pre, s.amp, s.cab, ...s.post].map((b) => (b ? { ...b, params: b.params.length, enabled: undefined, pedal: 'pedal' in b && b.pedal ? `${b.pedal.id}|${b.pedal.capture?.path ?? ''}` : undefined } : null)))

const flat = (s: ChainSpec) => [...s.pre, s.amp, s.cab, ...s.post].filter((b): b is BlockSpec => Boolean(b))

export const modelInfo = (id: string) => infos[id]

export function referenceChain(preset = currentPreset(getState())) {
  const s = getState()
  const p = { ...preset, referenceTone: undefined }
  const r = resolveChain(p, s.settings.audio.inputTrimDb, 0, infos)
  if (r.pending.length || Object.keys(r.failed).length) throw new Error('현재 프리셋의 장비 소리를 먼저 불러와 주세요')
  return r.spec
}

// A link can arrive while the app is still loading the amp and cabinet.
// Wait for those paths before building reference candidates for the first time.
export async function waitForSounds(preset: Preset) {
  const state = () => resolveChain(preset, getState().settings.audio.inputTrimDb, 0, infos)
  if (!state().pending.length) return
  await new Promise<void>((resolve, reject) => {
    const done = () => {
      off()
      window.clearTimeout(timer)
    }
    const off = onPaths(() => {
      if (state().pending.length) return
      done()
      resolve()
    })
    const timer = window.setTimeout(() => {
      done()
      reject(new Error('앰프나 캐비닛 소리를 불러오는 데 시간이 걸려요. 잠시 후 다시 시도해 주세요.'))
    }, 30000)
  })
}

async function run() {
  queued = false
  if (busy) {
    again = true
    return
  }
  busy = true
  try {
    const s = getState()
    if (!s.ready) return
    const p = playingPreset(s)
    const inDb = s.settings.audio.inputTrimDb
    const master = s.settings.masterDb
    const r = resolveChain(p, inDb, master, infos)
    setEngine({ loading: Object.fromEntries([...r.pending.map((id) => [id, 'loading'] as const), ...Object.keys(r.failed).map((id) => [id, 'error'] as const)]), errors: r.failed })
    const shape = shapeOf(r.spec)
    if (!last || shape !== lastShape) {
      const report = await call('engine_set_chain', { spec: r.spec })
      last = r.spec
      lastShape = shape
      let changed = false
      for (const b of report.blocks) {
        if (b.model && JSON.stringify(infos[b.id]) !== JSON.stringify(b.model)) {
          infos[b.id] = b.model
          changed = true
        }
      }
      const errs = Object.fromEntries(report.blocks.filter((b) => !b.ok && b.error).map((b) => [b.id, b.error!]))
      setEngine({ report, errors: { ...r.failed, ...errs } })
      if (changed) again = true
    } else {
      const prev = new Map(flat(last).map((b) => [b.id, b]))
      for (const b of flat(r.spec)) {
        const o = prev.get(b.id)
        if (!o) continue
        if (o.enabled !== b.enabled) void call('engine_set_bypass', { id: b.id, enabled: b.enabled })
        b.params.forEach((v, i) => {
          if (o.params[i] !== v) void call('engine_set_param', { id: b.id, index: i, value: v })
        })
      }
      for (const l of r.spec.keys?.layers ?? []) {
        const o = last.keys?.layers.find((x) => x.id === l.id)
        if (!o) continue
        l.params.forEach((v, i) => {
          if (o.params[i] !== v) void call('engine_set_param', { id: l.id, index: i, value: v })
        })
        const [{ id, instrument: _, params: __, ...place }, { id: _i, instrument: _k, params: _p, ...was }] = [l, o]
        if (JSON.stringify(place) !== JSON.stringify(was)) void call('engine_set_layer', { id, place })
      }
      last = r.spec
    }
    if (r.spec.inputGainDb !== lastIn) {
      lastIn = r.spec.inputGainDb
      void call('engine_set_input_gain', { db: lastIn })
    }
    if (master + p.volume !== lastMaster) {
      lastMaster = master + p.volume
      void call('engine_set_master', { db: lastMaster })
    }
  } catch (e) {
    setEngine({ error: String(e) })
  } finally {
    busy = false
    if (again) {
      again = false
      schedule()
    }
  }
}

export function schedule() {
  if (queued) return
  queued = true
  soon(() => void run())
}

export function resetSync() {
  last = null
  lastShape = ''
  lastIn = NaN
  lastMaster = NaN
  schedule()
}

export function startSync() {
  listen(() => {
    const s = getState()
    const p = playingPreset(s)
    const key = [p, s.settings.audio.inputTrimDb, s.settings.masterDb]
    if (key.some((x, i) => x !== (lastPreset as unknown[] | null)?.[i])) {
      lastPreset = key
      schedule()
    }
  })
  onPaths(schedule)
  onGear(schedule)
  schedule()
}
