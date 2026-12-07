import { RigEngine } from 'rig-engine'
import { getModel } from './models'
import type { AssetInfo, DSP, Services } from './types'
import { loadAsset, type AssetRef } from './library'
import { dbToGain, gainNode, loadWorklets, makeLimiter, setParam, type CompNode } from './util'

export interface BlockState {
  uid: string
  model: string
  on: boolean
  params: Record<string, number>
  asset?: string
}

export interface Patch {
  id: string
  name: string
  pre: BlockState[]
  amp: BlockState
  cab: BlockState
  loop: BlockState[]
  volume: number
  instrument?: 'guitar' | 'bass'
  scenes?: (Record<string, boolean> | null)[]
  scene?: number
  tap?: number
}

export type InputMode =
  | { type: 'none' }
  | { type: 'live'; deviceId?: string; channel: number }
  | { type: 'clip'; url: string }

export type AssetStatus = { state: 'loading' | 'ready' | 'error'; message?: string; seconds?: number; info?: AssetInfo }

interface Slot {
  uid: string
  model: string
  dsp: DSP
  inG: GainNode
  outG: GainNode
  wet: GainNode
  dry: GainNode
  on: boolean
  asset?: string
  params: Record<string, number>
  tap?: number
  assetJob: number
  latency: number
}

export interface LatencyReport {
  dsp: number
  base: number
  output: number
  input: number
  rate: number
  quantum: number
  mode: 'low' | 'safe'
  live: boolean
  inputRate?: number
  inputLabel?: string
  underruns?: number
}

type Stats = { averageLatency?: number; underrunEvents?: number }
type Ctx = AudioContext & { outputLatency?: number; renderQuantumSize?: number; playbackStats?: Stats }

export interface RigOptions {
  latency: 'low' | 'safe'
  sinkId?: string
}

export class Rig {
  ctx: AudioContext
  private engine: Promise<RigEngine> | null = null
  private svc: Services
  private head: GainNode
  private trim: GainNode
  private tail: GainNode
  private patchVol: GainNode
  private master: GainNode
  private mute: GainNode
  private limiter: CompNode
  private inAn: AnalyserNode
  private outAn: AnalyserNode
  private slots = new Map<string, Slot>()
  private order: string[] = []
  private source: AudioNode | null = null
  private stream: MediaStream | null = null
  private clip: AudioBufferSourceNode | null = null
  private buf = new Float32Array(8192)
  inputLatency = 0
  inputRate?: number
  inputLabel?: string
  mode: 'low' | 'safe' = 'low'
  onAsset: (uid: string, s: AssetStatus) => void = () => {}
  private loadedAt = 0
  /** True for a few seconds after a model loads: starting a model can glitch once, which is not a buffer problem. */
  loading() {
    return performance.now() - this.loadedAt < 12000
  }
  resolveAsset: (id: string) => AssetRef | undefined = () => undefined
  t3kFetch?: (url: string) => Promise<Blob>

  static async create(opts: RigOptions) {
    const ctx = makeContext(opts)
    await loadWorklets(ctx)
    const r = new Rig(ctx)
    r.mode = opts.latency
    return r
  }

  private constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.svc = {
      engine: () => (this.engine ??= RigEngine.attach(ctx)),
      worklets: loadWorklets(ctx),
      ir: async (id) => {
        const ref = this.resolveAsset(id)
        if (!ref) throw new Error(`IR ${id} 없음`)
        const a = await loadAsset(ctx, ref, this.t3kFetch)
        if (a.kind !== 'ir') throw new Error('IR이 아니에요')
        return a.buffer
      },
      nam: async (id) => {
        const ref = this.resolveAsset(id)
        if (!ref) throw new Error(`${id} 없음`)
        return loadAsset(ctx, ref, this.t3kFetch)
      },
    }
    this.head = gainNode(ctx)
    this.trim = gainNode(ctx)
    this.tail = gainNode(ctx)
    this.patchVol = gainNode(ctx)
    this.master = gainNode(ctx, 0.8)
    this.mute = gainNode(ctx, 1)
    this.limiter = makeLimiter(ctx)
    this.inAn = ctx.createAnalyser()
    this.inAn.fftSize = 8192
    this.outAn = ctx.createAnalyser()
    this.outAn.fftSize = 2048
    this.head.connect(this.trim)
    this.trim.connect(this.inAn)
    this.tail.connect(this.patchVol).connect(this.master).connect(this.mute).connect(this.limiter)
    this.limiter.connect(this.outAn)
    this.limiter.connect(ctx.destination)
    this.wire()
  }

  latency(): LatencyReport {
    const c = this.ctx as Ctx
    let dsp = 0
    for (const uid of this.order) {
      const s = this.slots.get(uid)
      if (s?.on) dsp += s.latency
    }
    const ps = c.playbackStats
    const track = this.stream?.getAudioTracks()[0] as (MediaStreamTrack & { stats?: Stats }) | undefined
    const ts = track?.stats?.averageLatency
    return {
      dsp: (dsp / c.sampleRate) * 1000,
      base: (c.baseLatency || 0) * 1000,
      output: ps?.averageLatency ? ps.averageLatency * 1000 : (c.outputLatency || 0) * 1000,
      input: this.inputLatency * 1000 + (ts ?? 0),
      rate: c.sampleRate,
      quantum: c.renderQuantumSize || 128,
      mode: this.mode,
      live: Boolean(this.stream),
      inputRate: this.inputRate,
      inputLabel: this.inputLabel,
      underruns: ps?.underrunEvents,
    }
  }

  async resume() {
    if (this.ctx.state !== 'running') await this.ctx.resume()
  }

  async close() {
    this.stopSource()
    for (const s of this.slots.values()) s.dsp.dispose?.()
    await this.ctx.close()
  }

  setMaster(v: number) {
    setParam(this.master.gain, v, this.ctx)
  }

  setTrim(db: number) {
    setParam(this.trim.gain, dbToGain(db), this.ctx)
  }

  setMuted(m: boolean) {
    setParam(this.mute.gain, m ? 0 : 1, this.ctx, 0.005)
  }


  private stopSource() {
    this.clip?.stop()
    this.clip = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.source?.disconnect()
    this.source = null
    this.inputLatency = 0
    this.inputRate = undefined
    this.inputLabel = undefined
  }

  async setInput(mode: InputMode) {
    this.stopSource()
    if (mode.type === 'none') return
    if (mode.type === 'clip') {
      const res = await fetch(mode.url)
      const data = await res.arrayBuffer()
      const buffer = await this.ctx.decodeAudioData(data)
      const src = this.ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      const g = gainNode(this.ctx, 1)
      src.connect(g).connect(this.head)
      src.start()
      this.clip = src
      this.source = g
      return
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: mode.deviceId ? { exact: mode.deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
        sampleRate: { ideal: this.ctx.sampleRate },
        latency: { ideal: 0 },
      } as MediaTrackConstraints,
    })
    this.stream = stream
    const track = stream.getAudioTracks()[0]
    const settings = track.getSettings() as MediaTrackSettings & { latency?: number }
    this.inputLatency = settings.latency ?? 0
    this.inputRate = settings.sampleRate
    this.inputLabel = track.label
    const src = this.ctx.createMediaStreamSource(stream)
    const chans = settings.channelCount ?? 1
    const pick = gainNode(this.ctx)
    if (chans > 1) {
      const split = this.ctx.createChannelSplitter(chans)
      src.connect(split)
      if (mode.channel >= 2) {
        split.connect(pick, 0)
        split.connect(pick, 1)
        pick.gain.value = 0.5
      } else {
        split.connect(pick, Math.min(mode.channel, chans - 1))
      }
    } else {
      src.connect(pick)
    }
    pick.channelCount = 1
    pick.channelCountMode = 'explicit'
    pick.connect(this.head)
    this.source = pick
    return { channels: chans, label: track.label }
  }

  private withTap(params: Record<string, number>, tap?: number) {
    return tap ? { ...params, tap_ms: tap } : params
  }

  private makeSlot(b: BlockState, tap?: number): Slot {
    const def = getModel(b.model)
    if (!def) throw new Error(`unknown model ${b.model}`)
    const dsp = def.build(this.ctx, this.svc)
    const inG = gainNode(this.ctx)
    const outG = gainNode(this.ctx)
    const wet = gainNode(this.ctx, b.on ? 1 : 0)
    const dry = gainNode(this.ctx, b.on ? 0 : 1)
    inG.connect(dsp.input)
    dsp.output.connect(wet).connect(outG)
    inG.connect(dry).connect(outG)
    dsp.update(this.withTap(b.params, tap))
    return { uid: b.uid, model: b.model, dsp, inG, outG, wet, dry, on: b.on, params: b.params, tap, assetJob: 0, latency: 0 }
  }

  private disposeSlot(s: Slot) {
    s.inG.disconnect()
    s.outG.disconnect()
    s.dsp.output.disconnect()
    s.dsp.dispose?.()
  }

  private async loadSlotAsset(s: Slot, id: string | undefined) {
    const job = ++s.assetJob
    if (!s.dsp.setAsset) return
    if (!id) {
      await s.dsp.setAsset(null, s.params)
      s.latency = 0
      this.onAsset(s.uid, { state: 'ready' })
      return
    }
    const ref = this.resolveAsset(id)
    if (!ref) {
      this.onAsset(s.uid, { state: 'error', message: '라이브러리에 없는 파일이에요' })
      return
    }
    this.onAsset(s.uid, { state: 'loading' })
    try {
      const data = await loadAsset(this.ctx, ref, this.t3kFetch)
      if (job !== s.assetJob) return
      const info = await s.dsp.setAsset(data, s.params)
      if (job !== s.assetJob) return
      s.latency = (info && info.latency) || 0
      this.loadedAt = performance.now()
      this.onAsset(s.uid, { state: 'ready', seconds: info ? info.seconds : undefined, info: info || undefined })
    } catch (e) {
      if (job !== s.assetJob) return
      this.onAsset(s.uid, { state: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }

  reload(uid: string) {
    const s = this.slots.get(uid)
    if (s) void this.loadSlotAsset(s, s.asset)
  }

  apply(p: Patch) {
    const blocks = [...p.pre, p.amp, p.cab, ...p.loop]
    const seen = new Set<string>()
    let rewire = blocks.length !== this.order.length
    blocks.forEach((b, i) => {
      seen.add(b.uid)
      let s = this.slots.get(b.uid)
      if (s && s.model !== b.model) {
        this.disposeSlot(s)
        this.slots.delete(b.uid)
        s = undefined
      }
      if (!s) {
        s = this.makeSlot(b, p.tap)
        this.slots.set(b.uid, s)
        rewire = true
        s.asset = b.asset
        void this.loadSlotAsset(s, b.asset)
      } else {
        if (s.params !== b.params || s.tap !== p.tap) {
          s.params = b.params
          s.tap = p.tap
          s.dsp.update(this.withTap(b.params, p.tap))
        }
        if (s.on !== b.on) {
          s.on = b.on
          setParam(s.wet.gain, b.on ? 1 : 0, this.ctx, 0.006)
          setParam(s.dry.gain, b.on ? 0 : 1, this.ctx, 0.006)
        }
        if (s.asset !== b.asset) {
          s.asset = b.asset
          void this.loadSlotAsset(s, b.asset)
        }
      }
      if (this.order[i] !== b.uid) rewire = true
    })
    for (const [uid, s] of this.slots) {
      if (!seen.has(uid)) {
        this.disposeSlot(s)
        this.slots.delete(uid)
        rewire = true
      }
    }
    if (rewire) {
      this.order = blocks.map((b) => b.uid)
      this.wire()
    }
    setParam(this.patchVol.gain, dbToGain(p.volume), this.ctx)
  }

  private wire() {
    this.trim.disconnect()
    this.trim.connect(this.inAn)
    for (const s of this.slots.values()) s.outG.disconnect()
    let prev: AudioNode = this.trim
    for (const uid of this.order) {
      const s = this.slots.get(uid)
      if (!s) continue
      prev.connect(s.inG)
      prev = s.outG
    }
    prev.connect(this.tail)
  }

  async roundTrip(): Promise<number | null> {
    const ctx = this.ctx
    const src = this.source
    if (!this.stream || !src) return null
    await ctx.audioWorklet.addModule('/worklets/capture-rec.js')
    const sr = ctx.sampleRate
    const rec = new AudioWorkletNode(ctx, 'capture-recorder', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
    src.connect(rec)
    const len = Math.round(sr * 0.002)
    const click = new Float32Array(len).map((_, i) => 0.3 * Math.sin((2 * Math.PI * 2000 * i) / sr) * Math.sin((Math.PI * i) / len))
    const gap = Math.round(sr * 0.25)
    const n = 6
    const buf = ctx.createBuffer(1, gap * n, sr)
    for (let k = 0; k < n; k++) buf.getChannelData(0).set(click, k * gap)
    const play = ctx.createBufferSource()
    play.buffer = buf
    play.connect(ctx.destination)
    const g = this.mute.gain
    const prevMute = g.value
    g.cancelScheduledValues(0)
    g.setValueAtTime(0, ctx.currentTime)
    const start = Math.round((ctx.currentTime + 0.15) * sr)
    const frames = gap * n + Math.round(sr * 0.3)
    const chunks: Float32Array[] = []
    const done = new Promise<void>((resolve) => {
      rec.port.onmessage = (e) => {
        const m = e.data as { type: string; data?: Float32Array[]; final?: boolean }
        if (m.type === 'chunk' && m.data) {
          chunks.push(m.data[0])
          if (m.final) resolve()
        } else if (m.type === 'end') resolve()
      }
      setTimeout(resolve, (frames / sr) * 1000 + 3000)
    })
    rec.port.postMessage({ cmd: 'rec', start, frames })
    play.start(start / sr)
    await done
    src.disconnect(rec)
    g.cancelScheduledValues(0)
    g.setValueAtTime(prevMute, ctx.currentTime)
    const y = new Float32Array(chunks.reduce((s, c) => s + c.length, 0))
    let o = 0
    for (const c of chunks) {
      y.set(c, o)
      o += c.length
    }
    const lags: number[] = []
    for (let k = 0; k < n; k++) {
      let best = 0
      let at = -1
      for (let l = 0; l < gap - len; l++) {
        let acc = 0
        const base = k * gap + l
        if (base + len > y.length) break
        for (let i = 0; i < len; i++) acc += click[i] * y[base + i]
        if (Math.abs(acc) > best) {
          best = Math.abs(acc)
          at = l
        }
      }
      let energy = 0
      for (let i = 0; i < len; i++) energy += click[i] * click[i]
      if (at >= 0 && best > energy * 0.01) lags.push(at)
    }
    if (lags.length < 3) return null
    lags.sort((a, b) => a - b)
    const mid = lags[lags.length >> 1]
    if (lags.filter((l) => Math.abs(l - mid) < sr * 0.001).length < 3) return null
    return (mid / sr) * 1000
  }

  levels() {
    const read = (an: AnalyserNode) => {
      const n = Math.min(an.fftSize, 2048)
      const b = this.buf.subarray(0, n)
      an.getFloatTimeDomainData(b)
      let peak = 0
      for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(b[i]))
      return peak
    }
    return { input: read(this.inAn), output: read(this.outAn) }
  }

  pitch(): { hz: number; clarity: number } | null {
    const n = this.inAn.fftSize
    const b = this.buf.subarray(0, n)
    this.inAn.getFloatTimeDomainData(b)
    let rms = 0
    for (let i = 0; i < n; i++) rms += b[i] * b[i]
    rms = Math.sqrt(rms / n)
    if (rms < 0.004) return null
    const m = Math.floor(n / 4)
    const small = new Float32Array(m)
    for (let i = 0; i < m; i++) small[i] = (b[i * 4] + b[i * 4 + 1] + b[i * 4 + 2] + b[i * 4 + 3]) * 0.25
    return yin(small, this.ctx.sampleRate / 4)
  }
}

function makeContext(opts: RigOptions): AudioContext {
  const base: AudioContextOptions & { sinkId?: string; renderSizeHint?: string | number } = { latencyHint: opts.latency === 'low' ? 0 : 'balanced' }
  if (opts.latency === 'low' && 'renderQuantumSize' in BaseAudioContext.prototype) base.renderSizeHint = 64
  const tries: (typeof base)[] = []
  if (opts.sinkId && 'setSinkId' in AudioContext.prototype) tries.push({ ...base, sinkId: opts.sinkId })
  tries.push(base, { latencyHint: base.latencyHint })
  for (const t of tries) {
    try {
      return new AudioContext(t)
    } catch {
      continue
    }
  }
  return new AudioContext()
}

function yin(x: Float32Array, sr: number) {
  const maxTau = Math.min(Math.floor(sr / 28), Math.floor(x.length / 2))
  const minTau = Math.max(2, Math.floor(sr / 1400))
  const w = x.length - maxTau
  const cm = new Float32Array(maxTau + 1)
  let run = 0
  for (let tau = 1; tau <= maxTau; tau++) {
    let s = 0
    for (let i = 0; i < w; i++) {
      const diff = x[i] - x[i + tau]
      s += diff * diff
    }
    run += s
    cm[tau] = run > 0 ? (s * tau) / run : 1
  }
  let best = -1
  for (let tau = minTau; tau < maxTau; tau++) {
    if (cm[tau] < 0.15) {
      while (tau + 1 < maxTau && cm[tau + 1] < cm[tau]) tau++
      best = tau
      break
    }
  }
  if (best < 1) return null
  const a = cm[best - 1]
  const b0 = cm[best]
  const c = cm[best + 1]
  const den = a - 2 * b0 + c
  const shift = den !== 0 ? (a - c) / (2 * den) : 0
  return { hz: sr / (best + shift), clarity: 1 - b0 }
}
