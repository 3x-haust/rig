// Records every input channel from a given context frame and reports peak levels.
class CaptureRecorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.job = null
    this.peaks = []
    this.since = 0
    this.port.onmessage = (e) => {
      const m = e.data
      if (m.cmd === 'rec') this.job = { start: m.start, frames: m.frames, done: 0, chunk: 8192, buf: null, fill: 0 }
      else if (m.cmd === 'cancel') this.job = null
    }
  }
  flush(job, final) {
    if (!job.buf || job.fill === 0) {
      if (final) this.port.postMessage({ type: 'end' })
      return
    }
    const out = job.buf.map((b) => b.slice(0, job.fill))
    this.port.postMessage({ type: 'chunk', data: out, final, done: job.done, frames: job.frames }, out.map((b) => b.buffer))
    job.buf = null
    job.fill = 0
  }
  process(inputs) {
    const input = inputs[0] || []
    const n = input[0] ? input[0].length : 128
    const nch = input.length
    if (this.peaks.length !== nch) this.peaks = new Array(nch).fill(0)
    for (let c = 0; c < nch; c++) {
      const ch = input[c]
      let p = this.peaks[c]
      for (let i = 0; i < ch.length; i++) {
        const v = ch[i] < 0 ? -ch[i] : ch[i]
        if (v > p) p = v
      }
      this.peaks[c] = p
    }
    this.since += n
    if (this.since >= sampleRate / 30) {
      this.port.postMessage({ type: 'level', peaks: this.peaks, frame: currentFrame })
      this.peaks = new Array(nch).fill(0)
      this.since = 0
    }
    const job = this.job
    if (job && nch > 0) {
      const from = Math.max(0, job.start - currentFrame)
      for (let i = from; i < n && job.done < job.frames; i++) {
        if (!job.buf) {
          job.buf = []
          for (let c = 0; c < nch; c++) job.buf.push(new Float32Array(job.chunk))
          job.fill = 0
        }
        for (let c = 0; c < nch; c++) job.buf[c][job.fill] = input[c][i]
        job.fill++
        job.done++
        if (job.fill === job.chunk) this.flush(job, false)
      }
      if (job.done >= job.frames) {
        this.flush(job, true)
        this.job = null
      }
    }
    return true
  }
}
registerProcessor('capture-recorder', CaptureRecorder)
