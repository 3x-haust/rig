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
