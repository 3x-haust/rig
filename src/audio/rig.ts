import { RigEngine } from 'rig-engine'
import { getModel } from './models'
import type { AssetInfo, DSP, Services } from './types'
import { loadAsset, type AssetRef } from './library'
import { dbToGain, gainNode, setParam } from './util'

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
  private limiter: DynamicsCompressorNode
  private inAn: AnalyserNode
  private outAn: AnalyserNode
  private slots = new Map<string, Slot>()
  private order: string[] = []
  private source: AudioNode | null = null
  private stream: MediaStream | null = null
  private clip: AudioBufferSourceNode | null = null
  private buf = new Float32Array(8192)
  inputLatency = 0
  onAsset: (uid: string, s: AssetStatus) => void = () => {}
  resolveAsset: (id: string) => AssetRef | undefined = () => undefined
  t3kFetch?: (url: string) => Promise<Blob>

  constructor(latency: 'low' | 'safe') {
    this.ctx = new AudioContext({ latencyHint: latency === 'low' ? 0 : 'balanced', sampleRate: 48000 })
    const ctx = this.ctx
    this.svc = {
      engine: () => (this.engine ??= RigEngine.attach(ctx)),
      worklets: ctx.audioWorklet.addModule('/worklets/gate.js'),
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
    this.limiter = ctx.createDynamicsCompressor()
    this.limiter.threshold.value = -2
    this.limiter.knee.value = 0
    this.limiter.ratio.value = 20
    this.limiter.attack.value = 0.001
    this.limiter.release.value = 0.08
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

  get latencyMs() {
    const c = this.ctx as AudioContext & { outputLatency?: number }
    return Math.round(((c.baseLatency || 0) + (c.outputLatency || 0) + this.inputLatency) * 1000)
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

  async setOutputDevice(id: string) {
    const c = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
    if (c.setSinkId) await c.setSinkId(id)
  }

  private stopSource() {
    this.clip?.stop()
    this.clip = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.source?.disconnect()
    this.source = null
    this.inputLatency = 0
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
        sampleRate: 48000,
        latency: 0,
      } as MediaTrackConstraints,
    })
    this.stream = stream
    const track = stream.getAudioTracks()[0]
    const settings = track.getSettings() as MediaTrackSettings & { latency?: number }
    this.inputLatency = settings.latency ?? 0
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
    return { uid: b.uid, model: b.model, dsp, inG, outG, wet, dry, on: b.on, params: b.params, tap, assetJob: 0 }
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
