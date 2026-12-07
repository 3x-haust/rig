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

export function shaper(ctx: BaseAudioContext, kind: ClipShape) {
  const s = ctx.createWaveShaper()
  s.curve = clipCurve(kind)
  s.oversample = '4x'
  return s
}

export function softSquareWave(ctx: BaseAudioContext) {
  const n = 16
  const real = new Float32Array(n)
  const imag = new Float32Array(n)
  for (let k = 1; k < n; k += 2) imag[k] = (4 / (Math.PI * k)) * Math.exp(-k * 0.18)
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false })
}
