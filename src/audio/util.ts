export const dbToGain = (db: number) => Math.pow(10, db / 20)
export const gainToDb = (g: number) => 20 * Math.log10(Math.max(g, 1e-9))
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const expMap = (lo: number, hi: number, t: number) => lo * Math.pow(hi / lo, clamp(t, 0, 1))

const TC = 0.012

export function setParam(p: AudioParam, value: number, ctx: BaseAudioContext, tc = TC) {
  const now = ctx.currentTime
  p.cancelScheduledValues(now)
  p.setTargetAtTime(value, now, tc)
}

export function gainNode(ctx: BaseAudioContext, value = 1) {
  const g = ctx.createGain()
  g.gain.value = value
  return g
}

export function biquad(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, Q = 0.707, gain = 0) {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = frequency
  f.Q.value = Q
  f.gain.value = gain
  return f
}

export function chain(...nodes: AudioNode[]) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1])
  return nodes[nodes.length - 1]
}

const curveCache = new Map<string, Float32Array<ArrayBuffer>>()

export type ClipShape = 'soft' | 'hard' | 'germanium' | 'asym' | 'tube'

const SPAN = 24

function shape(kind: ClipShape, u: number) {
  switch (kind) {
    case 'soft':
      return Math.tanh(u)
    case 'hard':
      return u / Math.pow(1 + Math.pow(Math.abs(u), 3.2), 1 / 3.2)
    case 'germanium':
      return u / Math.pow(1 + Math.pow(Math.abs(u), 1.6), 1 / 1.6)
    case 'asym':
      return u >= 0 ? Math.tanh(u * 1.1) : 0.62 * Math.tanh(u * 0.75)
    case 'tube':
      return u >= 0 ? Math.tanh(u) : Math.tanh(u * 0.85) * 0.92
  }
}

export function clipCurve(kind: ClipShape) {
  const key = kind
  const hit = curveCache.get(key)
  if (hit) return hit
  const n = 16384
  const c = new Float32Array(new ArrayBuffer(n * 4))
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    c[i] = shape(kind, x * SPAN)
  }
  curveCache.set(key, c)
  return c
}

export const CLIP_SPAN = SPAN

const ready = new WeakMap<BaseAudioContext, Promise<void>>()
const loaded = new WeakSet<BaseAudioContext>()
let warned = false

export function loadWorklets(ctx: BaseAudioContext) {
  let p = ready.get(ctx)
  if (!p) {
    p = ctx.audioWorklet.addModule('/worklets/dsp.js').then(() => {
      loaded.add(ctx)
    })
    ready.set(ctx, p)
  }
  return p
}

const fallback = (what: string) => {
  if (!warned) console.warn(`worklets not loaded yet: ${what} falls back to a native node`)
  warned = true
}

export type ClipNode = AudioNode & { setCurve(kind: ClipShape): void }

const SHAPES: ClipShape[] = ['soft', 'hard', 'germanium', 'asym', 'tube']

export function clipNode(ctx: BaseAudioContext, curve: ClipShape | Float32Array<ArrayBuffer>, key = 'custom'): ClipNode {
  if (!loaded.has(ctx)) {
    fallback('clipper')
    const s = ctx.createWaveShaper() as WaveShaperNode & ClipNode
    s.curve = typeof curve === 'string' ? clipCurve(curve) : curve
    s.setCurve = (c) => {
      s.curve = clipCurve(c)
    }
    return s
  }
  const custom = typeof curve !== 'string'
  const n = new AudioWorkletNode(ctx, 'rig-clip', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: 'explicit',
    parameterData: { shape: custom ? SHAPES.length : SHAPES.indexOf(curve) },
    processorOptions: custom ? { key, curve } : {},
  }) as AudioWorkletNode & ClipNode
  const shape = n.parameters.get('shape')!
  n.setCurve = (c) => {
    shape.cancelScheduledValues(0)
    shape.setValueAtTime(SHAPES.indexOf(c), ctx.currentTime)
  }
  return n
}

export type CompNode = AudioNode & Pick<DynamicsCompressorNode, 'threshold' | 'knee' | 'ratio' | 'attack' | 'release'>

export function compressor(ctx: BaseAudioContext): CompNode {
  if (!loaded.has(ctx)) {
    fallback('compressor')
    return ctx.createDynamicsCompressor()
  }
  const n = new AudioWorkletNode(ctx, 'rig-comp', { numberOfInputs: 1, numberOfOutputs: 1 })
  const p = (k: string) => n.parameters.get(k)!
  return Object.assign(n, { threshold: p('threshold'), knee: p('knee'), ratio: p('ratio'), attack: p('attack'), release: p('release') })
}

export function makeLimiter(ctx: BaseAudioContext) {
  const l = compressor(ctx)
  l.threshold.value = -2
  l.knee.value = 0
  l.ratio.value = 20
  l.attack.value = loaded.has(ctx) ? 0 : 0.001
  l.release.value = 0.08
  return l
}

export function shaper(ctx: BaseAudioContext, kind: ClipShape) {
  return clipNode(ctx, kind)
}

export function softSquareWave(ctx: BaseAudioContext) {
  const n = 16
  const real = new Float32Array(n)
  const imag = new Float32Array(n)
  for (let k = 1; k < n; k += 2) imag[k] = (4 / (Math.PI * k)) * Math.exp(-k * 0.18)
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false })
}
