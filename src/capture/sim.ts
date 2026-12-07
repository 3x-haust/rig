/**
 * Simulated gear for tests and demos: set `window.__rigCaptureSim` before opening
 * the capture screen and the wizard records from this instead of the audio
 * interface. The "gear" is rendered offline (one of the app's pedals, a NAM /
 * AIDA-X model from the library, a built-in drive, or any function), then
 * delayed, scaled and mixed with noise like a real reamp loop.
 */
import { RigEngine } from 'rig-engine'
import { getModel, defaultParams } from '../audio/models'
import { PEDAL_PREFIX } from '../audio/pedal'
import { BUILTIN, LIBRARY, loadAsset } from '../audio/library'
import type { Services } from '../audio/types'
import { loadWorklets } from '../audio/util'
import type { CaptureIO, PlayOptions } from './io'

export interface CaptureSim {
  /** Round-trip latency in samples. Default 211. */
  latency?: number
  /** 'drive' | 'pedal:<catalog id>' | 'model:<library id>' | a function of (signal, knobs). */
  gear?: string | ((x: Float32Array, knobs: number[]) => Float32Array | Promise<Float32Array>)
  /** Pedal parameter the captured knob turns (pedal gear), e.g. 'drive'. */
  knobParam?: string
  /** Fixed pedal parameters. */
  params?: Record<string, number>
  gain?: number
  noiseDb?: number
  inputChannels?: number
  outputChannels?: number
  /** Input channel (0-based) the return arrives on. Default: 0. */
  returnChannel?: number
  /** Playback speed relative to real time (default 40). */
  speed?: number
}

declare global {
  interface Window {
    __rigCaptureSim?: CaptureSim
  }
}

const SR = 48000

function drive(x: Float32Array, k: number) {
  const y = new Float32Array(x.length)
  const hp = Math.exp((-2 * Math.PI * 720) / SR)
  const lp = Math.exp((-2 * Math.PI * 3200) / SR)
  const g = 1 + 12 * k
  let h1 = 0
  let px = 0
  let l1 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]
    h1 = hp * (h1 + v - px)
    px = v
    const s = Math.tanh((v + h1 * (g - 1) * 0.6) * 1.2) / 1.2
    l1 = (1 - lp) * s + lp * l1
    y[i] = 0.7 * l1
  }
  return y
}

async function render(x: Float32Array, setup: (ctx: OfflineAudioContext, svc: Services) => Promise<{ input: AudioNode; output: AudioNode }>) {
  const ctx = new OfflineAudioContext(1, x.length, SR)
  const refs = new Map([...BUILTIN, ...LIBRARY].map((r) => [r.id, r]))
  const svc: Services = {
    engine: () => RigEngine.attach(ctx),
    worklets: loadWorklets(ctx),
    ir: async (id) => {
      const a = await loadAsset(ctx, refs.get(id)!)
      if (a.kind !== 'ir') throw new Error('IR')
      return a.buffer
    },
  }
  await svc.worklets
  const { input, output } = await setup(ctx, svc)
  const buf = ctx.createBuffer(1, x.length, SR)
  buf.copyToChannel(x as Float32Array<ArrayBuffer>, 0)
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.connect(input)
  output.connect(ctx.destination)
  src.start()
  return (await ctx.startRendering()).getChannelData(0)
}

async function gearOut(sim: CaptureSim, x: Float32Array, knobs: number[]): Promise<Float32Array> {
  const g = sim.gear ?? 'drive'
  const k = knobs[0] ?? 0.5
  if (typeof g === 'function') return g(x, knobs)
  if (g === 'drive') return drive(x, k)
  if (g.startsWith('pedal:')) {
    const def = getModel(PEDAL_PREFIX + g.slice(6))
    if (!def) throw new Error(`no pedal ${g}`)
    return render(x, async (ctx, svc) => {
      const dsp = def.build(ctx as unknown as AudioContext, svc)
      const p = { ...defaultParams(def), ...sim.params }
      const knob = sim.knobParam && def.params.find((q) => q.id === sim.knobParam)
      if (knob) p[knob.id] = knob.min + k * (knob.max - knob.min)
      dsp.update(p)
      if (dsp.setAsset) await dsp.setAsset(null, p)
      dsp.update(p)
      await svc.worklets
      return dsp
    })
  }
  if (g.startsWith('model:')) {
    const ref = [...BUILTIN, ...LIBRARY].find((r) => r.id === g.slice(6))
    if (!ref) throw new Error(`no model ${g}`)
    return render(x, async (ctx) => {
      const a = await loadAsset(ctx, ref)
      if (a.kind !== 'nam') throw new Error('not a model')
      const node = await (await RigEngine.attach(ctx)).createNode()
      const info = await node.load(a.json, { fileName: ref.name })
      if (info.params.length) node.setParam(0, k)
      return { input: node, output: node }
    })
  }
  throw new Error(`unknown sim gear ${g}`)
}

export function simIO(sim: CaptureSim): CaptureIO {
  const inCh = sim.inputChannels ?? 2
  let levelFn: ((p: number[]) => void) | null = null
  let idle = 0
  const tickIdle = () => {
    window.clearInterval(idle)
    idle = window.setInterval(() => levelFn?.(new Array(inCh).fill(Math.pow(10, (sim.noiseDb ?? -84) / 20) * 2)), 50)
  }
  return {
    sampleRate: SR,
    inputChannels: inCh,
    outputChannels: sim.outputChannels ?? 4,
    label: '시뮬레이터 (테스트)',
    simulated: true,
    listen(fn) {
      levelFn = fn
      tickIdle()
      return () => {
        if (levelFn === fn) {
          levelFn = null
          window.clearInterval(idle)
        }
      }
    },
    async play(x: Float32Array, _out: number, opts: PlayOptions = {}) {
      const lat = sim.latency ?? 211
      const frames = x.length + Math.round((opts.tail ?? 0.6) * SR)
      const wet = await gearOut(sim, x, opts.knobs ?? [])
      const gain = sim.gain ?? 1
      const noise = Math.pow(10, (sim.noiseDb ?? -84) / 20) * Math.sqrt(3)
      let s = 12345
      const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1
      const ret = new Float32Array(frames)
      for (let i = 0; i < frames; i++) {
        const j = i - lat
        const v = (j >= 0 && j < wet.length ? wet[j] * gain : 0) + noise * rnd()
        ret[i] = Math.max(-1, Math.min(1, v))
      }
      const chans = Array.from({ length: inCh }, (_, c) => (c === (sim.returnChannel ?? 0) ? ret : new Float32Array(frames).map(() => noise * rnd())))
      const speed = sim.speed ?? 40
      const block = Math.round(SR / 30) * speed
      for (let o = 0; o < frames; o += block) {
        if (opts.abort?.aborted) throw new DOMException('멈췄어요', 'AbortError')
        const peaks = chans.map((c) => {
          let p = 0
          for (let i = o; i < Math.min(frames, o + block); i++) p = Math.max(p, Math.abs(c[i]))
          return p
        })
        opts.onLevel?.(peaks)
        levelFn?.(peaks)
        opts.onProgress?.(Math.min(frames, o + block), frames)
        await new Promise((r) => setTimeout(r, 1000 / 30))
      }
      return chans
    },
    async close() {
      levelFn = null
      window.clearInterval(idle)
    },
  }
}
