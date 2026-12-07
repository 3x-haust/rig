import { clamp } from './util'

const LO = 100
const HI = 5000
const POINTS = 48

export function irGainDb(buffer: AudioBuffer) {
  const taps = buffer.getChannelData(0)
  const n = Math.min(taps.length, Math.round(buffer.sampleRate * 0.5))
  let acc = 0
  for (let k = 0; k < POINTS; k++) {
    const f = LO * Math.pow(HI / LO, k / (POINTS - 1))
    const w = (2 * Math.PI * f) / buffer.sampleRate
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    let c = 1
    let s = 0
    let re = 0
    let im = 0
    for (let i = 0; i < n; i++) {
      const x = taps[i]
      re += x * c
      im += x * s
      const c2 = c * cw - s * sw
      s = s * cw + c * sw
      c = c2
    }
    acc += re * re + im * im
  }
  const mean = acc / POINTS
  if (!(mean > 0) || !Number.isFinite(mean)) return 0
  return clamp(-10 * Math.log10(mean), -36, 36)
}

export function shapeDecay(ctx: BaseAudioContext, src: AudioBuffer, t: number) {
  const len = src.length
  const keep = Math.max(0.15, t)
  const out = ctx.createBuffer(src.numberOfChannels, Math.max(1, Math.round(len * Math.min(1, keep + 0.1))), src.sampleRate)
  const tau = (src.duration * keep) / 3
  for (let c = 0; c < src.numberOfChannels; c++) {
    const a = src.getChannelData(c)
    const b = out.getChannelData(c)
    for (let i = 0; i < b.length; i++) {
      const time = i / src.sampleRate
      const env = t >= 0.98 ? 1 : Math.exp(-time / Math.max(0.02, tau))
      const fade = i > b.length - 256 ? (b.length - i) / 256 : 1
      b[i] = a[i] * env * fade
    }
  }
  return out
}

export function toMono(ctx: BaseAudioContext, buf: AudioBuffer) {
  if (buf.numberOfChannels === 1) return buf
  const out = ctx.createBuffer(1, buf.length, buf.sampleRate)
  const o = out.getChannelData(0)
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < d.length; i++) o[i] += d[i] / buf.numberOfChannels
  }
  return out
}
