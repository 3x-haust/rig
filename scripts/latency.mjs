// Latency breakdown: what the browser adds (context/device) and what our DSP adds, per factory patch and per block.
// PLAYWRIGHT=… CHROMIUM=… BASE=http://localhost:5173/ node scripts/latency.mjs   (OUT=latency-report.json)
// Offline: impulse delay through each patch chain (wired like Rig.apply) and through each block alone. The onset is the
// first sample above 5 % of the response peak; the peak of an amp/cab response is its own shape (mic distance etc), not added delay.
// Real time: the same chains inside a running AudioContext, recorded next to the dry signal, so render-quantum hops would show.
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright')
import { writeFileSync } from 'node:fs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage()
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log('console:', m.text()))
await page.goto(process.env.BASE ?? 'http://localhost:5173/')

const res = await page.evaluate(async () => {
  const { factoryPatches } = await import('/src/state/presets.ts')
  const { getModel } = await import('/src/audio/models.ts')
  const lib = await import('/src/audio/library.ts')
  const { RigEngine } = await import('/node_modules/rig-engine/dist/index.js')
  const util = await import('/src/audio/util.ts')
  const refs = new Map([...lib.BUILTIN, ...lib.LIBRARY].map((r) => [r.id, r]))
  const SR = 48000
  const T0 = 2048

  const services = (ctx) => {
    const svc = {
      engine: () => (svc._e ??= RigEngine.attach(ctx)),
      worklets: util.loadWorklets ? util.loadWorklets(ctx) : ctx.audioWorklet.addModule('/worklets/gate.js'),
      ir: async (id) => (await lib.loadAsset(ctx, refs.get(id))).buffer,
      nam: async (id) => lib.loadAsset(ctx, refs.get(id)),
    }
    return svc
  }
  const assets = new Map()
  const assetFor = async (ctx, id) => {
    if (!id) return null
    const ref = refs.get(id)
    if (!ref) return null
    if (!assets.has(id)) assets.set(id, lib.loadAsset(new OfflineAudioContext(1, 1, SR), ref))
    return assets.get(id)
  }
  const build = async (ctx, blocks, tap) => {
    const svc = services(ctx)
    await svc.worklets.catch(() => undefined)
    const head = ctx.createGain()
    let prev = head
    const disposers = []
    const info = []
    for (const b of blocks) {
      const def = getModel(b.model)
      const dsp = def.build(ctx, svc)
      const inG = ctx.createGain()
      const outG = ctx.createGain()
      const wet = util.gainNode(ctx, b.on ? 1 : 0)
      const dry = util.gainNode(ctx, b.on ? 0 : 1)
      inG.connect(dsp.input)
      dsp.output.connect(wet).connect(outG)
      inG.connect(dry).connect(outG)
      const params = tap ? { ...b.params, tap_ms: tap } : b.params
      dsp.update(params)
      let mi = null
      if (dsp.setAsset) mi = (await dsp.setAsset(await assetFor(ctx, b.asset), params)) ?? null
      dsp.update(params)
      prev.connect(inG)
      prev = outG
      disposers.push(() => dsp.dispose?.())
      info.push({ name: def.pedal?.name ?? def.name, on: b.on, asset: b.asset, format: mi?.format, modelRate: mi?.sampleRate, latency: mi?.latency })
    }
    return { head, tail: prev, dispose: () => disposers.forEach((f) => f()), info }
  }
  const delayOf = (y, x, t0) => {
    let max = 0
    for (let i = 0; i < y.length; i++) max = Math.max(max, Math.abs(y[i]))
    if (max < 1e-9) return { onset: null, peak: null }
    let onset = -1
    let peak = 0
    for (let i = 0; i < y.length; i++) {
      if (onset < 0 && Math.abs(y[i]) > max * 0.05) onset = i
      if (Math.abs(y[i]) > Math.abs(y[peak])) peak = i
    }
    return { onset: onset - t0, peak: peak - t0 }
  }
  const renderOffline = async (blocks, tap, input, secs) => {
    const ctx = new OfflineAudioContext(1, Math.round(SR * secs), SR)
    const c = await build(ctx, blocks, tap)
    const src = ctx.createBufferSource()
    src.buffer = input
    src.connect(c.head)
    c.tail.connect(ctx.destination)
    src.start()
    const out = (await ctx.startRendering()).getChannelData(0).slice()
    c.dispose()
    return { out, info: c.info }
  }
  const impulse = (amp) => {
    const b = new AudioBuffer({ length: SR, sampleRate: SR })
    b.getChannelData(0)[T0] = amp
    return b
  }
  // A tone burst first (opens noise gates, settles models), then an impulse; the burst-only render is
  // subtracted so only the impulse response is left.
  const probe = (withImpulse) => {
    const b = new AudioBuffer({ length: SR, sampleRate: SR })
    const c = b.getChannelData(0)
    for (let i = T0 - 1800; i < T0 - 600; i++) c[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / SR) * Math.sin((Math.PI * (i - T0 + 1800)) / 1200)
    if (withImpulse) c[T0] += 0.25
    return b
  }
  const measureOffline = async (blocks, tap) => {
    const a = await renderOffline(blocks, tap, probe(true), 0.5)
    const b = await renderOffline(blocks, tap, probe(false), 0.5)
    const d = new Float32Array(a.out.length)
    for (let i = 0; i < d.length; i++) d[i] = a.out[i] - b.out[i]
    return { ...delayOf(d.subarray(T0 - 64, T0 + SR * 0.05), null, 64), info: a.info }
  }

  const ctxInfo = []
  for (const hint of [0, 'interactive', 'balanced', 'playback']) {
    const c = new AudioContext({ latencyHint: hint })
    await c.resume().catch(() => undefined)
    await new Promise((r) => setTimeout(r, 300))
    ctxInfo.push({ hint: String(hint), sampleRate: c.sampleRate, baseLatency: c.baseLatency, outputLatency: c.outputLatency, renderSizeHint: 'renderSizeHint' in AudioContext.prototype || undefined })
    await c.close()
  }
  const limiter = await (async () => {
    const ctx = new OfflineAudioContext(1, SR / 2, SR)
    if (util.loadWorklets) await util.loadWorklets(ctx)
    let n
    if (util.makeLimiter) n = util.makeLimiter(ctx)
    else {
      n = ctx.createDynamicsCompressor()
      n.threshold.value = -2
      n.knee.value = 0
      n.ratio.value = 20
      n.attack.value = 0.001
      n.release.value = 0.08
    }
    if (n.ready) await n.ready
    const src = ctx.createBufferSource()
    src.buffer = impulse(0.05)
    src.connect(n.input ?? n)
    ;(n.output ?? n).connect(ctx.destination)
    src.start()
    return delayOf((await ctx.startRendering()).getChannelData(0).subarray(T0 - 64, SR * 0.1), null, 64)
  })()

  const realtime = async (blocks, tap) => {
    const ctx = new AudioContext({ latencyHint: 0 })
    await ctx.audioWorklet.addModule('/worklets/capture-rec.js')
    const c = await build(ctx, blocks, tap)
    const merge = ctx.createChannelMerger(2)
    const rec = new AudioWorkletNode(ctx, 'capture-recorder', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'discrete' })
    merge.connect(rec)
    const src = ctx.createBufferSource()
    src.buffer = probe(true)
    const ref = ctx.createBufferSource()
    ref.buffer = impulse(0.25)
    ref.connect(merge, 0, 0)
    src.connect(c.head)
    c.tail.connect(merge, 0, 1)
    await ctx.resume()
    await new Promise((r) => setTimeout(r, 1500))
    const start = Math.round((ctx.currentTime + 0.3) * SR)
    src.start(start / SR)
    ref.start(start / SR)
    const chunks = [[], []]
    await new Promise((done) => {
      rec.port.onmessage = (e) => {
        const m = e.data
        if (m.type === 'chunk') {
          chunks[0].push(m.data[0])
          chunks[1].push(m.data[1])
          if (m.final) done()
        } else if (m.type === 'end') done()
      }
      rec.port.postMessage({ cmd: 'rec', start: start - 1024, frames: SR / 2 })
      setTimeout(done, 6000)
    })
    const cat = (a) => {
      const n = a.reduce((s, x) => s + x.length, 0)
      const o = new Float32Array(n)
      let k = 0
      for (const x of a) {
        o.set(x, k)
        k += x.length
      }
      return o
    }
    const dry = cat(chunks[0])
    const wet = cat(chunks[1])
    const at = dry.findIndex((v) => Math.abs(v) > 0.1)
    c.dispose()
    await ctx.close()
    if (at < 0) return null
    const off = (await renderOffline(blocks, tap, probe(true), 0.5)).out
    let best = -Infinity
    let lag = 0
    for (let l = -512; l <= 512; l++) {
      let acc = 0
      for (let i = T0 - 1800; i < T0 + 2400; i++) {
        const j = at - T0 + i + l
        if (j >= 0 && j < wet.length) acc += off[i] * wet[j]
      }
      if (acc > best) {
        best = acc
        lag = l
      }
    }
    return { onset: lag }
  }

  const passThrough = async (n) => {
    const ctx = new AudioContext({ latencyHint: 0 })
    if (!util.loadWorklets) return null
    await util.loadWorklets(ctx)
    await ctx.audioWorklet.addModule('/worklets/capture-rec.js')
    const merge = ctx.createChannelMerger(2)
    const rec = new AudioWorkletNode(ctx, 'capture-recorder', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'discrete' })
    merge.connect(rec)
    const src = ctx.createBufferSource()
    src.buffer = impulse(0.25)
    src.connect(merge, 0, 0)
    let prev = src
    for (let i = 0; i < n; i++) {
      const g = new AudioWorkletNode(ctx, 'rig-comp', { numberOfInputs: 1, numberOfOutputs: 1, parameterData: { threshold: 0, knee: 0, ratio: 1 } })
      prev.connect(g)
      prev = g
    }
    prev.connect(merge, 0, 1)
    await ctx.resume()
    await new Promise((r) => setTimeout(r, 500))
    const start = Math.round((ctx.currentTime + 0.2) * SR)
    src.start(start / SR)
    const got = await new Promise((done) => {
      const chunks = [[], []]
      rec.port.onmessage = (e) => {
        if (e.data.type === 'chunk') {
          chunks[0].push(...Array.from(e.data.data[0]))
          chunks[1].push(...Array.from(e.data.data[1]))
          if (e.data.final) done(chunks)
        }
      }
      rec.port.postMessage({ cmd: 'rec', start: start - 512, frames: 4096 })
      setTimeout(() => done(chunks), 3000)
    })
    await ctx.close()
    const a = got[0].findIndex((v) => Math.abs(v) > 0.01)
    const b = got[1].findIndex((v) => Math.abs(v) > 0.001)
    return b - a
  }

  const patches = factoryPatches()
  const out = { ctx: ctxInfo, limiter, worklets8: await passThrough(8), patches: [] }
  for (const p of patches) {
    const blocks = [...p.pre, p.amp, p.cab, ...p.loop]
    const chain = await measureOffline(blocks, p.tap)
    const rt = await realtime(blocks, p.tap)
    const per = []
    for (const b of blocks) {
      if (!b.on) continue
      const m = await measureOffline([b], p.tap)
      per.push({ name: m.info[0].name, onset: m.onset, peak: m.peak, format: m.info[0].format, modelRate: m.info[0].modelRate, reported: m.info[0].latency })
    }
    out.patches.push({ name: p.name, chain: { onset: chain.onset, peak: chain.peak }, realtime: rt, blocks: per })
  }
  return out
})
await browser.close()

const ms = (s) => (s === null || s === undefined ? '  -  ' : `${String(s).padStart(4)} (${((s / 48000) * 1000).toFixed(2)} ms)`)
console.log('AudioContext (this browser, headless = fake device):')
for (const c of res.ctx) console.log(`  latencyHint ${c.hint.padEnd(11)} rate ${c.sampleRate}  base ${(c.baseLatency * 1000).toFixed(2)} ms  output ${((c.outputLatency ?? 0) * 1000).toFixed(2)} ms`)
console.log(`master limiter: onset ${ms(res.limiter.onset)} peak ${ms(res.limiter.peak)}`)
console.log(`8 AudioWorklets in series, real time: ${res.worklets8} samples`)
for (const p of res.patches) {
  console.log(`\n${p.name}\n  chain (offline)  onset ${ms(p.chain.onset)}  peak ${ms(p.chain.peak)}   real time vs offline: ${ms(p.realtime?.onset)}`)
  for (const b of p.blocks) console.log(`  · ${b.name.padEnd(32)} onset ${ms(b.onset)}  peak ${ms(b.peak)}${b.format ? `  [${b.format} ${b.modelRate} Hz${b.reported !== undefined ? `, resampler ${b.reported}` : ''}]` : ''}`)
}
writeFileSync(process.env.OUT ?? 'latency-report.json', JSON.stringify(res, null, 1))
