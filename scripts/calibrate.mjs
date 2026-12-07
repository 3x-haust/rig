// Measures every pedal and amp at default settings and writes level trims.
// PLAYWRIGHT=… CHROMIUM=… BASE=http://localhost:5173/ node scripts/calibrate.mjs   (ONLY=id,id  NOCAPS=1  NODSP=1  KIND=pedal|amp)
// Start a fresh dev server first: this rewrites src/data, and a running server would serve two copies of the catalog module.
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright')
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const CAL = new URL('../src/data/calibration.json', import.meta.url)
const CAL_DSP = new URL('../src/data/calibration-dsp.json', import.meta.url)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage()
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()))
const BASE = process.env.BASE ?? 'http://localhost:5173/'
await page.goto(BASE)
const only = process.env.ONLY ? process.env.ONLY.split(',') : null
const kind = process.env.KIND
const ids = await page.evaluate(async ({ only, kind }) => {
  const { loadRows } = await import('/src/audio/catalog.ts')
  return (await loadRows()).filter((r) => r.kind !== 'cab' && (!kind || r.kind === kind) && (!only || only.includes(r.id))).map((r) => r.id)
}, { only, kind })
const BATCH = 300
const res = { dsp: {}, capture: {} }
for (let i = 0; i < ids.length; i += BATCH) {
  await page.goto(BASE)
  const part = await measure(ids.slice(i, i + BATCH))
  Object.assign(res.dsp, part.dsp)
  Object.assign(res.capture, part.capture)
  process.stderr.write(`${Math.min(ids.length, i + BATCH)}/${ids.length}\r`)
}
function measure(batch) {
return page.evaluate(async ({ batch, doCaps, doDsp }) => {
  const { loadRows, ensureGear, PEDAL_BY_ID, capturesOf } = await import('/src/audio/catalog.ts')
  const rows = (await loadRows()).filter((r) => batch.includes(r.id))
  await ensureGear(rows.map((r) => r.id))
  const PEDALS = rows.map((r) => PEDAL_BY_ID.get(r.id)).filter(Boolean)
  const { getModel, defaultParams } = await import('/src/audio/models.ts')
  const { calInfo } = await import('/src/audio/pedal.ts')
  const lib = await import('/src/audio/library.ts')
  const { loadWorklets } = await import('/src/audio/util.ts')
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
      worklets: loadWorklets(ctx),
      ir: async (id) => (await lib.loadAsset(ctx, refs.get(id))).buffer,
    }
    await svc.worklets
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
  const same = new Map()
  const capsDone = new Set()
  for (const p of PEDALS) {
    const m = getModel('p:' + p.id)
    const info = calInfo(p)
    const key = p.controls ? null : JSON.stringify([p.dsp, p.category, m.params.map((x) => [x.id, x.default])])
    if (doDsp)
      try {
        const db = key && same.has(key) ? same.get(key) : await run(m, null)
        if (key) same.set(key, db)
        out.dsp[p.id] = { db, ...info }
      } catch (e) { out.dsp[p.id] = { err: String(e), ...info } }
    if (!doCaps) continue
    const caps = capturesOf(p).map((s) => 'lib:' + s.id)
    if (!caps.length && p.alt) caps.push(p.alt.startsWith('builtin:') ? p.alt : 'lib:' + p.alt)
    for (const id of caps) {
      if (capsDone.has(id)) continue
      capsDone.add(id)
      const s = { id: id.startsWith('lib:') ? id.slice(4) : id }
      try {
        const ref = refs.get(id)
        const a = await lib.loadAsset(new OfflineAudioContext(1, 1, 48000), ref)
        out.capture[s.id] = { db: await run(m, a), pedal: p.id, target: info.target }
      } catch (e) { out.capture[s.id] = { err: String(e), pedal: p.id } }
    }
  }
  return out
}, { batch, doCaps: !process.env.NOCAPS, doDsp: !process.env.NODSP })
}
const cal = { ...JSON.parse(readFileSync(CAL, 'utf8')), dsp: JSON.parse(readFileSync(CAL_DSP, 'utf8')) }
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
if (caps.length && !only && !kind) { caps.sort((a, b) => a - b); cal.captureDefault = caps[Math.floor(caps.length / 2)] }
for (const k of Object.keys(cal.dsp)) if (cal.dsp[k] === 0) delete cal.dsp[k]
const { dsp, ...rest } = cal
writeFileSync(CAL_DSP, JSON.stringify(dsp, null, 0).replace(/,"/g, ',\n"'))
writeFileSync(CAL, JSON.stringify(rest, null, 0).replace(/,"/g, ',\n"'))
const data = new URL('../src/data/', import.meta.url)
for (const f of ['gear-core.json', ...readdirSync(new URL('gear/', data)).map((x) => `gear/${x}`)]) {
  const file = new URL(f, data)
  const list = JSON.parse(readFileSync(file, 'utf8'))
  for (const g of Object.values(list)) {
    if (typeof dsp[g.id] === 'number') g.cal = dsp[g.id]
    else delete g.cal
  }
  writeFileSync(file, JSON.stringify(list))
}
console.log(report.join('\n'))
console.log('captureDefault', cal.captureDefault, 'dsp entries', Object.keys(cal.dsp).length)
await browser.close()
