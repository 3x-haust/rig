// Zero-latency DSP blocks: noise gate, clipper (first-order antiderivative antialiasing), feed-forward compressor.
// Nothing here looks ahead or buffers: every output sample depends only on the current and past input samples.

class GateProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -60, minValue: -100, maxValue: 0, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.08, minValue: 0.005, maxValue: 2, automationRate: 'k-rate' },
    ]
  }
  constructor() {
    super()
    this.env = 0
    this.g = 0
    this.open = false
    this.hold = 0
  }
  process(inputs, outputs, params) {
    const input = inputs[0]
    const output = outputs[0]
    if (!input || input.length === 0) {
      for (const ch of output) ch.fill(0)
      return true
    }
    const thr = Math.pow(10, params.threshold[0] / 20)
    const close = thr * 0.5
    const rel = params.release[0]
    const envA = Math.exp(-1 / (sampleRate * 0.0005))
    const envR = Math.exp(-1 / (sampleRate * 0.03))
    const gA = Math.exp(-1 / (sampleRate * 0.0008))
    const gR = Math.exp(-1 / (sampleRate * rel))
    const holdN = Math.floor(sampleRate * 0.04)
    const n = input[0].length
    for (let i = 0; i < n; i++) {
      let x = 0
      for (let c = 0; c < input.length; c++) x = Math.max(x, Math.abs(input[c][i]))
      this.env = x > this.env ? envA * this.env + (1 - envA) * x : envR * this.env + (1 - envR) * x
      if (this.env > thr) {
        this.open = true
        this.hold = holdN
      } else if (this.env < close) {
        if (this.hold > 0) this.hold--
        else this.open = false
      }
      const target = this.open ? 1 : 0
      const k = target > this.g ? gA : gR
      this.g = k * this.g + (1 - k) * target
      for (let c = 0; c < output.length; c++) {
        const src = input[c] || input[0]
        output[c][i] = src[i] * this.g
      }
    }
    return true
  }
}
registerProcessor('rig-gate', GateProcessor)

// Transfer curve tables, shared by every clipper in this context. A curve follows WaveShaperNode
// semantics: curve[0] at x = -1, curve[n - 1] at x = +1, linear in between, held flat outside.
const tables = new Map()
const SHAPES = ['soft', 'hard', 'germanium', 'asym', 'tube']
const SPAN = 24

function shapeAt(kind, u) {
  switch (kind) {
    case 'soft':
      return Math.tanh(u)
    case 'hard':
      return u / Math.pow(1 + Math.pow(Math.abs(u), 3.2), 1 / 3.2)
    case 'germanium':
      return u / Math.pow(1 + Math.pow(Math.abs(u), 1.6), 1 / 1.6)
    case 'asym':
      return u >= 0 ? Math.tanh(u * 1.1) : 0.62 * Math.tanh(u * 0.75)
    default:
      return u >= 0 ? Math.tanh(u) : Math.tanh(u * 0.85) * 0.92
  }
}

function builtin(kind) {
  const hit = tables.get(kind)
  if (hit) return hit
  const n = 16384
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) c[i] = Math.fround(shapeAt(kind, ((i / (n - 1)) * 2 - 1) * SPAN))
  return tableOf(kind, c)
}

function tableOf(key, curve) {
  const hit = tables.get(key)
  if (hit) return hit
  const n = curve.length
  const c = Float64Array.from(curve)
  const h = 2 / (n - 1)
  const F = new Float64Array(n)
  for (let i = 1; i < n; i++) F[i] = F[i - 1] + 0.5 * h * (c[i - 1] + c[i])
  const t = { c, F, n, h, scale: (n - 1) / 2 }
  tables.set(key, t)
  return t
}

class ClipProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'shape', defaultValue: 0, minValue: 0, maxValue: SHAPES.length, automationRate: 'k-rate' }]
  }
  constructor(options) {
    super()
    const o = options.processorOptions || {}
    this.custom = o.curve ? tableOf(o.key, o.curve) : null
    this.shape = -1
    this.t = this.custom || builtin('soft')
    this.x0 = 0
    this.F0 = this.F(0)
  }
  f(x) {
    const t = this.t
    const u = (x + 1) * t.scale
    if (u <= 0) return t.c[0]
    if (u >= t.n - 1) return t.c[t.n - 1]
    const i = Math.floor(u)
    return t.c[i] + (u - i) * (t.c[i + 1] - t.c[i])
  }
  F(x) {
    const t = this.t
    if (x <= -1) return t.c[0] * (x + 1)
    const u = (x + 1) * t.scale
    if (u >= t.n - 1) return t.F[t.n - 1] + t.c[t.n - 1] * (x - 1)
    const i = Math.floor(u)
    const d = (u - i) * t.h
    return t.F[i] + t.c[i] * d + (0.5 * (t.c[i + 1] - t.c[i]) * d * d) / t.h
  }
  process(inputs, outputs, params) {
    const s = Math.round(params.shape[0])
    if (s !== this.shape) {
      this.shape = s
      this.t = s >= SHAPES.length && this.custom ? this.custom : builtin(SHAPES[Math.min(s, SHAPES.length - 1)])
      this.F0 = this.F(this.x0)
    }
    const out = outputs[0][0]
    const input = inputs[0]
    const x = input && input.length ? input[0] : null
    let x0 = this.x0
    let F0 = this.F0
    for (let i = 0; i < out.length; i++) {
      const x1 = x ? x[i] : 0
      const F1 = this.F(x1)
      const dx = x1 - x0
      out[i] = dx > 1e-6 || dx < -1e-6 ? (F1 - F0) / dx : this.f(0.5 * (x0 + x1))
      x0 = x1
      F0 = F1
    }
    this.x0 = x0
    this.F0 = F0
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out)
    return true
  }
}
registerProcessor('rig-clip', ClipProcessor)

// Feed-forward compressor with the same parameters, static curve and automatic makeup gain as the
// Web Audio DynamicsCompressorNode, minus its 6 ms look-ahead delay.
const dbToLin = (db) => Math.pow(10, db / 20)
const linToDb = (x) => (x <= 0 ? -1000 : 20 * Math.log10(x))

class CompProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -24, minValue: -100, maxValue: 0, automationRate: 'k-rate' },
      { name: 'knee', defaultValue: 30, minValue: 0, maxValue: 40, automationRate: 'k-rate' },
      { name: 'ratio', defaultValue: 12, minValue: 1, maxValue: 20, automationRate: 'k-rate' },
      { name: 'attack', defaultValue: 0.003, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.25, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ]
  }
  constructor() {
    super()
    this.key = ''
    this.env = 0
    this.g = 0
    this.detR = Math.exp(-1 / (sampleRate * 0.005))
  }
  knee(x) {
    if (x < this.linThr) return x
    return this.linThr + (1 - Math.exp(-this.k * (x - this.linThr))) / this.k
  }
  slopeAt(x) {
    if (x < this.linThr) return 1
    const x2 = x * 1.001
    return (linToDb(this.knee(x2)) - linToDb(this.knee(x))) / (linToDb(x2) - linToDb(x))
  }
  sat(x) {
    if (x < this.kneeThr) return this.knee(x)
    return dbToLin(this.yKneeDb + (linToDb(x) - this.kneeDb) / this.ratio)
  }
  curve(thr, knee, ratio) {
    const key = `${thr}|${knee}|${ratio}`
    if (key === this.key) return
    this.key = key
    this.linThr = dbToLin(thr)
    this.ratio = ratio
    this.kneeDb = thr + knee
    this.kneeThr = dbToLin(this.kneeDb)
    let lo = 0.1
    let hi = 10000
    this.k = 5
    for (let i = 0; i < 15; i++) {
      if (this.slopeAt(this.kneeThr) < 1 / ratio) hi = this.k
      else lo = this.k
      this.k = Math.sqrt(lo * hi)
    }
    this.yKneeDb = linToDb(this.knee(this.kneeThr))
    this.makeup = Math.pow(1 / this.sat(1), 0.6)
  }
  process(inputs, outputs, params) {
    const output = outputs[0]
    const input = inputs[0]
    const n = output[0].length
    if (!input || input.length === 0) {
      for (const ch of output) ch.fill(0)
      return true
    }
    this.curve(params.threshold[0], params.knee[0], params.ratio[0])
    const at = params.attack[0]
    const rt = params.release[0]
    const aC = at > 0 ? Math.exp(-1 / (sampleRate * at)) : 0
    const rC = rt > 0 ? Math.exp(-1 / (sampleRate * rt)) : 0
    const detR = this.detR
    const lin = this.linThr
    const makeup = this.makeup
    let env = this.env
    let g = this.g
    for (let i = 0; i < n; i++) {
      let a = 0
      for (let c = 0; c < input.length; c++) {
        const v = input[c][i]
        if (v > a) a = v
        else if (-v > a) a = -v
      }
      env = a > env ? a : a + (env - a) * detR
      const target = env > lin && env > 1e-4 ? linToDb(this.sat(env) / env) : 0
      g = target < g ? target + (g - target) * aC : target + (g - target) * rC
      const k = dbToLin(g) * makeup
      for (let c = 0; c < output.length; c++) output[c][i] = (input[c] || input[0])[i] * k
    }
    this.env = env
    this.g = g
    return true
  }
}
registerProcessor('rig-comp', CompProcessor)
