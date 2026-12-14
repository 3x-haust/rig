import type { Preset } from '../model/types'
import type { BlockSpec, ChainSpec, ModelInfo } from './contract'
import { call } from './bridge'
import { onPaths, resolveChain } from './resolve'
import { currentPreset, getState, listen, setEngine } from '../app/store'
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

// Monitor only. A preview must never enter edit history, preset saves or the analysis input.
let monitor: { source: Preset; rig: Preset } | null = null
export function monitorTone(source: Preset, rig: Preset) {
  const active = { source, rig }
  monitor = active
  schedule()
  return () => {
    if (monitor === active) { monitor = null; schedule() }
  }
}

export function audiblePreset(s: ReturnType<typeof getState>) {
  const p = currentPreset(s)
  return s.ui.sheet?.kind === 'referenceTone' && monitor?.source === p ? monitor.rig : p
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
    const p = audiblePreset(s)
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
  requestAnimationFrame(() => void run())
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
    const p = audiblePreset(s)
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
