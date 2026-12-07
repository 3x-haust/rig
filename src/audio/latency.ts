const SHAPER: Record<OverSampleType, number> = { none: 0, '2x': 128, '4x': 192 }
let compSeconds = 0.006

export const shaperLatency = (ctx: BaseAudioContext, os: OverSampleType) => SHAPER[os] / ctx.sampleRate

export const compLatency = () => compSeconds

export function latencyOf(ctx: BaseAudioContext, n: WaveShaperNode | DynamicsCompressorNode) {
  return n instanceof DynamicsCompressorNode ? compSeconds : shaperLatency(ctx, n.oversample)
}

export function aligner(ctx: BaseAudioContext, seconds = 0) {
  const d = ctx.createDelay(0.1)
  d.delayTime.value = seconds
  return d
}

const peak = (a: Float32Array) => {
  let bi = 0
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > Math.abs(a[bi])) bi = i
  return bi
}

async function measure(make: (ctx: OfflineAudioContext) => AudioNode, amp: number) {
  const sr = 48000
  const ctx = new OfflineAudioContext(1, 4096, sr)
  const b = ctx.createBuffer(1, 4096, sr)
  b.getChannelData(0)[64] = amp
  const src = ctx.createBufferSource()
  src.buffer = b
  src.connect(make(ctx)).connect(ctx.destination)
  src.start()
  return peak((await ctx.startRendering()).getChannelData(0)) - 64
}

let measured: Promise<void> | null = null

export function measureLatency() {
  measured ??= (async () => {
    try {
      const line = new Float32Array(4097).map((_, i) => (i / 4096) * 2 - 1)
      for (const os of ['2x', '4x'] as const)
        SHAPER[os] = await measure((ctx) => {
          const s = ctx.createWaveShaper()
          s.curve = line
          s.oversample = os
          return s
        }, 0.5)
      compSeconds = (await measure((ctx) => ctx.createDynamicsCompressor(), 0.01)) / 48000
    } catch {
      return
    }
  })()
  return measured
}
