/** Audio in/out for capturing gear: play a signal on one output channel and record every input channel. */

export interface PlayOptions {
  onLevel?: (peaks: number[]) => void
  onProgress?: (done: number, total: number) => void
  /** Knob positions of this pass (used by the simulator only). */
  knobs?: number[]
  abort?: AbortSignal
  /** Extra seconds recorded after the signal ends (latency + tails). */
  tail?: number
}

export interface CaptureIO {
  readonly sampleRate: number
  readonly inputChannels: number
  readonly outputChannels: number
  readonly label: string
  readonly simulated: boolean
  /** Play `x` on output channel `out` (0-based); resolves with all input channels, index 0 = first sample sent. */
  play(x: Float32Array, out: number, opts?: PlayOptions): Promise<Float32Array[]>
  /** Live input peaks while nothing plays. Returns a stop function. */
  listen(onLevel: (peaks: number[]) => void): () => void
  close(): Promise<void>
}

export interface LiveConfig {
  inputId?: string
  outputId?: string
}

const SR = 48000

export async function openLiveIO(cfg: LiveConfig): Promise<CaptureIO> {
  const ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' })
  const sink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
  if (cfg.outputId && sink.setSinkId) await sink.setSinkId(cfg.outputId)
  await ctx.audioWorklet.addModule('/worklets/capture-rec.js')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: cfg.inputId ? { exact: cfg.inputId } : undefined,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 8 },
      sampleRate: SR,
    } as MediaTrackConstraints,
  })
  const track = stream.getAudioTracks()[0]
  const inCh = Math.max(1, track.getSettings().channelCount ?? 1)
  const src = ctx.createMediaStreamSource(stream)
  const rec = new AudioWorkletNode(ctx, 'capture-recorder', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: inCh,
    channelCountMode: 'explicit',
    channelInterpretation: 'discrete',
  })
  const sinkGain = ctx.createGain()
  sinkGain.gain.value = 0
  src.connect(rec).connect(sinkGain).connect(ctx.destination)
  const outCh = Math.max(2, ctx.destination.maxChannelCount || 2)
  ctx.destination.channelCount = outCh
  ctx.destination.channelCountMode = 'explicit'
  ctx.destination.channelInterpretation = 'discrete'
  const merger = ctx.createChannelMerger(outCh)
  merger.connect(ctx.destination)
  if (ctx.state !== 'running') await ctx.resume()

  let levelFn: ((p: number[]) => void) | null = null
  let jobFn: ((m: { type: string; data?: Float32Array[]; final?: boolean; done?: number; frames?: number }) => void) | null = null
  rec.port.onmessage = (e) => {
    const m = e.data
    if (m.type === 'level') levelFn?.(m.peaks)
    else jobFn?.(m)
  }

  let busy = false
  return {
    sampleRate: ctx.sampleRate,
    inputChannels: inCh,
    outputChannels: outCh,
    label: track.label,
    simulated: false,
    listen(onLevel) {
      levelFn = onLevel
      return () => {
        if (levelFn === onLevel) levelFn = null
      }
    },
    play(x, out, opts = {}) {
      if (busy) return Promise.reject(new Error('이미 재생 중이에요'))
      busy = true
      const prevLevel = levelFn
      if (opts.onLevel) levelFn = opts.onLevel
      const buf = ctx.createBuffer(1, x.length, ctx.sampleRate)
      buf.copyToChannel(x as Float32Array<ArrayBuffer>, 0)
      const node = ctx.createBufferSource()
      node.buffer = buf
      node.connect(merger, 0, Math.min(out, outCh - 1))
      const frames = x.length + Math.round((opts.tail ?? 0.6) * ctx.sampleRate)
      const start = Math.ceil((ctx.currentTime + 0.25) * ctx.sampleRate)
      const chunks: Float32Array[][] = []
      return new Promise<Float32Array[]>((resolve, reject) => {
        let timer = 0
        const finish = (err?: unknown) => {
          busy = false
          jobFn = null
          levelFn = prevLevel
          window.clearTimeout(timer)
          opts.abort?.removeEventListener('abort', onAbort)
          try {
            node.stop()
          } catch {
            /* not started */
          }
          node.disconnect()
          if (err) {
            rec.port.postMessage({ cmd: 'cancel' })
            reject(err)
            return
          }
          const n = chunks.reduce((s, c) => s + c[0].length, 0)
          const nch = chunks[0]?.length ?? inCh
          const outArr = Array.from({ length: nch }, () => new Float32Array(n))
          let o = 0
          for (const c of chunks) {
            c.forEach((ch, i) => outArr[i].set(ch, o))
            o += c[0].length
          }
          resolve(outArr)
        }
        const onAbort = () => finish(new DOMException('멈췄어요', 'AbortError'))
        opts.abort?.addEventListener('abort', onAbort)
        const watchdog = () => {
          timer = window.setTimeout(() => finish(new Error('입력 장치에서 소리가 오지 않아요. 장치 연결을 확인해 주세요.')), 4000)
        }
        jobFn = (m) => {
          if (m.type === 'chunk' && m.data) {
            chunks.push(m.data)
            opts.onProgress?.(m.done ?? 0, m.frames ?? frames)
            window.clearTimeout(timer)
            watchdog()
            if (m.final) finish()
          } else if (m.type === 'end') finish()
        }
        rec.port.postMessage({ cmd: 'rec', start, frames })
        node.start(start / ctx.sampleRate)
        timer = window.setTimeout(() => finish(new Error('입력 장치에서 소리가 오지 않아요. 장치 연결을 확인해 주세요.')), 4000 + 250)
      })
    },
    async close() {
      levelFn = null
      stream.getTracks().forEach((t) => t.stop())
      await ctx.close()
    },
  }
}

export async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[])
  return {
    inputs: all.filter((d) => d.kind === 'audioinput'),
    outputs: all.filter((d) => d.kind === 'audiooutput'),
  }
}
