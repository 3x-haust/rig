const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright')
import { readFileSync, writeFileSync } from 'node:fs'
const CAL = new URL('../src/data/calibration.json', import.meta.url)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage()
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()))
await page.goto(process.env.BASE ?? 'http://localhost:5173/')
const only = process.env.ONLY ? process.env.ONLY.split(',') : null
const res = await page.evaluate(async ({ only, doCaps }) => {
  const { PEDALS, capturesOf } = await import('/src/audio/catalog.ts')
  const { getModel, defaultParams } = await import('/src/audio/models.ts')
  const { calInfo } = await import('/src/audio/pedal.ts')
  const lib = await import('/src/audio/library.ts')
  const { RigEngine } = await import('/node_modules/rig-engine/dist/index.js')
  const refs = new Map([...lib.BUILTIN, ...lib.LIBRARY].map((r) => [r.id, r]))
  const data = await (await fetch(lib.DI_CLIPS[0].url)).arrayBuffer()
  const tmp = new OfflineAudioContext(1, 48000, 48000)
  const buf = await tmp.decodeAudioData(data)
  const secs = 8
  const rms = (a) => { let s = 0; for (const x of a) s += x * x; return Math.sqrt(s / a.length) }
  const inRms = rms(buf.getChannelData(0).subarray(0, 48000 * secs))
  const run = async (model, asset) => {
    const ctx = new OfflineAudioContext(1, 48000 * secs, 48000)
    const svc = {
      engine: () => RigEngine.attach(ctx),
      worklets: ctx.audioWorklet.addModule('/worklets/gate.js'),
      ir: async (id) => (await lib.loadAsset(ctx, refs.get(id))).buffer,
    }
    const dsp = model.build(ctx, svc)
    const p = defaultParams(model)
    dsp.update(p)
    if (dsp.setAsset) await dsp.setAsset(asset, p)
    dsp.update(p)
    const src = ctx.createBufferSource(); src.buffer = buf
    src.connect(dsp.input); dsp.output.connect(ctx.destination); src.start()
    const r = await ctx.startRendering()
    const d = r.getChannelData(0)
    dsp.dispose?.()
    if (d.some((x) => !Number.isFinite(x))) return NaN
    return 20 * Math.log10(rms(d) / inRms)
  }
  const out = { dsp: {}, capture: {} }
  for (const p of PEDALS) {
    if (only && !only.includes(p.id)) continue
    const m = getModel('p:' + p.id)
    const info = calInfo(p)
    try {
      out.dsp[p.id] = { db: await run(m, null), ...info }
    } catch (e) { out.dsp[p.id] = { err: String(e), ...info } }
    if (!doCaps) continue
    for (const s of capturesOf(p)) {
      try {
        const ref = refs.get('lib:' + s.id)
        const a = await lib.loadAsset(new OfflineAudioContext(1, 1, 48000), ref)
        out.capture[s.id] = { db: await run(m, a), pedal: p.id, target: info.target }
      } catch (e) { out.capture[s.id] = { err: String(e), pedal: p.id } }
    }
  }
  return out
}, { only, doCaps: !process.env.NOCAPS })
const cal = JSON.parse(readFileSync(CAL, 'utf8'))
const clamp = (v) => Math.max(-30, Math.min(30, v))
const report = []
for (const [id, r] of Object.entries(res.dsp)) {
  if (r.err || !Number.isFinite(r.db)) { report.push(`DSP ERR ${id} ${r.err ?? r.db}`); continue }
  const old = cal.dsp[id] ?? 0
  const next = +clamp(old + r.target - r.db).toFixed(1)
  if (Math.abs(r.db - r.target) > 1.5) report.push(`dsp ${id} ${r.family} measured ${r.db.toFixed(1)} target ${r.target} -> cal ${next}`)
  cal.dsp[id] = next
}
const caps = []
for (const [id, r] of Object.entries(res.capture)) {
  if (r.err || !Number.isFinite(r.db)) { report.push(`CAP ERR ${id} ${r.err ?? r.db}`); continue }
  const old = cal.capture[id] ?? 0
  const next = +clamp(old + r.target - r.db).toFixed(1)
  report.push(`cap ${id} measured ${r.db.toFixed(1)} -> cal ${next}`)
  cal.capture[id] = next
  caps.push(next)
}
if (caps.length) { caps.sort((a, b) => a - b); cal.captureDefault = caps[Math.floor(caps.length / 2)] }
for (const k of Object.keys(cal.dsp)) if (cal.dsp[k] === 0) delete cal.dsp[k]
writeFileSync(CAL, JSON.stringify(cal, null, 0).replace(/,"/g, ',\n"'))
console.log(report.join('\n'))
console.log('captureDefault', cal.captureDefault, 'dsp entries', Object.keys(cal.dsp).length)
await browser.close()
