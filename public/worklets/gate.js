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
