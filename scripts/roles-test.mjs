// Renders every pedal control at its extremes and checks that each one changes the sound,
// then measures knob sweep curves for pedals with published circuit values (docs/CIRCUITS.md).
// PLAYWRIGHT=… CHROMIUM=… BASE=http://localhost:5173/ node scripts/roles-test.mjs
// ONLY=id,id limits the pedals, CAPS=1 also tests each pedal around its default capture.
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright')
import { writeFileSync } from 'node:fs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage()
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()))
await page.goto(process.env.BASE ?? 'http://localhost:5173/')
const only = process.env.ONLY ? process.env.ONLY.split(',') : null

const SWEEPS = [
  { pedal: 'ibanez-ts808', role: 'gain', metric: 'gain', span: 19.4, tol: 2, src: 'ElectroSmash TS808: 1 + (51k + 500k A) / 4.7k = 21.6 to 41 dB' },
  { pedal: 'proco-rat-2', role: 'gain', metric: 'gain', span: 51.7, tol: 3, src: 'ElectroSmash RAT: G = 1 + 100k / Z, Z = (560 + 4.7 uF) || (47 + 2.2 uF), closed loop G / (1 + jfG / GBW) with LM308 GBW about 316 kHz (30 dB at 10 kHz): 51.7 dB at 1 kHz' },
  { pedal: 'proco-rat-2', role: 'filter', metric: 'corner', at: [1], expect: [475], tol: 0.3, src: 'ElectroSmash RAT: 1 / (2 pi (100k + 1.5k) 3.3 nF) = 475 Hz' },
  { pedal: 'boss-ds1', role: 'gain', metric: 'gain', span: 26.5, tol: 2, src: 'ElectroSmash DS-1: op-amp stage 0 to 26.5 dB' },
  { pedal: 'dunlop-ffm1', role: 'gain', metric: 'gain', span: 37, tol: 3, src: 'ElectroSmash Fuzz Face: 18 to 55 dB' },
  { pedal: 'dunlop-gcb95', role: 'position', metric: 'peak', at: [0, 1], expect: [2200, 400], tol: 0.25, src: 'Dunlop GCB95 / ElectroSmash Cry Baby: toe about 2.2 kHz, heel about 400 Hz' },
  { pedal: 'boss-dd3', role: 'time', metric: 'delay', at: [1], expect: [800], tol: 0.05, src: 'BOSS DD-3 manual: 12.5 to 800 ms' },
  { pedal: 'mxr-m169', role: 'time', metric: 'delay', at: [0, 1], expect: [20, 600], tol: 0.1, src: 'MXR M169 manual: 20 to 600 ms' },
]

const res = await page.evaluate(
  async ({ only, caps, SWEEPS }) => {
    const { PEDAL_BY_ID, capturesOf, defaultCapture } = await import('/src/audio/catalog.ts')
    const PEDALS = [...PEDAL_BY_ID.values()].filter((p) => !p.kind && p.controls)
    const { getModel, defaultParams } = await import('/src/audio/models.ts')
    const { pedalParams, familyOf } = await import('/src/audio/families.ts')
    const lib = await import('/src/audio/library.ts')
    const { loadWorklets } = await import('/src/audio/util.ts')
    const { RigEngine } = await import('/node_modules/rig-engine/dist/index.js')
    const refs = new Map([...lib.BUILTIN, ...lib.LIBRARY].map((r) => [r.id, r]))
    const SR = 48000
    const data = await (await fetch(lib.DI_CLIPS[0].url)).arrayBuffer()
    const di = await new OfflineAudioContext(1, SR, SR).decodeAudioData(data)
    const rms = (a) => {
      let s = 0
      for (const x of a) s += x * x
      return Math.sqrt(s / a.length)
    }
    const dbOf = (x) => 20 * Math.log10(Math.max(x, 1e-12))
    const render = async (model, params, asset, input, secs) => {
      const ctx = new OfflineAudioContext(1, SR * secs, SR)
      const svc = {
        engine: () => RigEngine.attach(ctx),
        worklets: loadWorklets(ctx),
        ir: async (id) => (await lib.loadAsset(ctx, refs.get(id))).buffer,
      }
      await svc.worklets
      const dsp = model.build(ctx, svc)
      await new Promise((r) => setTimeout(r, 0))
      dsp.update(params)
      if (dsp.setAsset) await dsp.setAsset(asset, params)
      dsp.update(params)
      const src = ctx.createBufferSource()
      src.buffer = input
      src.connect(dsp.input)
      dsp.output.connect(ctx.destination)
      src.start()
      const out = (await ctx.startRendering()).getChannelData(0).slice()
      dsp.dispose?.()
      return out
    }
    const inRms = rms(di.getChannelData(0).subarray(0, SR * 2))
    const compare = (a, b) => {
      const d = new Float32Array(a.length)
      for (let i = 0; i < a.length; i++) d[i] = a[i] - b[i]
      return dbOf(rms(d) / Math.max(rms(a), rms(b), 1e-9))
    }
    const ALIGN = /^(blend|mix|dry|wet|core_on|sat_on|stage2_on)$/
    const TIMEISH = /delay|reverb|chorus|flanger|phaser|vibe|tremolo|octave|pitch|thru|other|looper|synth|tuner/
    const lagOf = (a, b) => {
      const s0 = SR * 0.5
      const n = SR * 0.5
      let best = -Infinity
      let lag = 0
      for (let l = -400; l <= 400; l++) {
        let acc = 0
        for (let i = s0; i < s0 + n; i += 2) acc += a[i] * b[i + l]
        if (acc > best) {
          best = acc
          lag = l
        }
      }
      let ea = 0
      let eb = 0
      for (let i = s0; i < s0 + n; i += 2) {
        ea += a[i] * a[i]
        eb += b[i + lag] * b[i + lag]
      }
      return best / Math.sqrt(ea * eb + 1e-30) > 0.5 ? lag : 0
    }
    const roleTest = async (p, asset) => {
      const m = getModel('p:' + p.id)
      const { roles } = pedalParams(p)
      const base = defaultParams(m)
      const ref = await render(m, base, asset, di, 2)
      const out = { level: dbOf(rms(ref) / inRms), nan: ref.some((x) => !Number.isFinite(x)), controls: [] }
      const { roles: rs } = pedalParams(p)
      const echoes = Object.values(rs).some((r) => /^(time|echo_time|feedback|decay|pre|rate|depth|mod|up|down|pitch)$/.test(r))
      if (!TIMEISH.test(familyOf(p)) && familyOf(p) !== 'wah' && !echoes) {
        const imp = new AudioBuffer({ length: SR * 1.5, sampleRate: SR })
        imp.getChannelData(0)[SR] = 1e-3
        const h = (await render(m, base, asset, imp, 1.5)).subarray(SR - 50, SR + 1000)
        let main = 0
        for (let i = 0; i < h.length; i++) if (Math.abs(h[i]) > Math.abs(h[main])) main = i
        let echo = 0
        for (let i = 0; i < h.length; i++) if (Math.abs(i - main) > 110 && Math.abs(h[i]) > Math.abs(h[echo])) echo = i
        let before = 0
        for (let i = Math.max(0, echo - 40); i < echo - 15; i++) before = Math.max(before, Math.abs(h[i]))
        const dist = Math.abs(echo - main) > 110 ? echo - main : 0
        out.split = dist && Math.abs(h[echo]) > 0.3 * Math.abs(h[main]) && Math.abs(h[echo]) > 2 * before ? dist : 0
      }
      for (const d of m.params) {
        const role = roles[d.id] ?? d.id
        if (role === 'util') continue
        const lo = await render(m, { ...base, [d.id]: d.min }, asset, di, 2)
        const hi = await render(m, { ...base, [d.id]: d.max }, asset, di, 2)
        let diff = compare(lo, hi)
        if (d.step === 1 && d.max - d.min >= 2 && diff <= -30)
          for (let v = d.min + 1; v < d.max && diff <= -30; v++) diff = Math.max(diff, compare(lo, await render(m, { ...base, [d.id]: v }, asset, di, 2)))
        const c = { id: d.id, role, diff, lo: dbOf(rms(lo) / inRms), hi: dbOf(rms(hi) / inRms) }
        const echoes = Object.values(roles).some((r) => /^(time|echo_time|feedback|decay|pre|rate|depth|mod|up|down|pitch)$/.test(r))
        if (ALIGN.test(role) && !TIMEISH.test(familyOf(p)) && !familyOf(p).startsWith('fuzz') && !echoes && rms(lo) > 1e-4 && rms(hi) > 1e-4) c.lag = lagOf(lo, hi)
        out.controls.push(c)
      }
      return out
    }
    const report = { dsp: {}, cap: {}, sweeps: [] }
    for (const p of PEDALS) {
      if (only && !only.includes(p.id)) continue
      try {
        report.dsp[p.id] = { family: familyOf(p), ...(await roleTest(p, null)) }
      } catch (e) {
        report.dsp[p.id] = { family: familyOf(p), err: String(e) }
      }
      const cap = caps && capturesOf(p).length ? defaultCapture(p) : null
      if (cap) {
        try {
          const a = await lib.loadAsset(new OfflineAudioContext(1, 1, SR), refs.get('lib:' + cap.id))
          report.cap[p.id] = { sound: cap.id, ...(await roleTest(p, a)) }
        } catch (e) {
          report.cap[p.id] = { sound: cap.id, err: String(e) }
        }
      }
    }
    const tone = (f, amp, secs) => {
      const b = new AudioBuffer({ length: SR * secs, sampleRate: SR })
      const c = b.getChannelData(0)
      for (let i = 0; i < c.length; i++) c[i] = amp * Math.sin((2 * Math.PI * f * i) / SR)
      return b
    }
    const LEAD = 0.5
    const impulse = (amp, secs) => {
      const b = new AudioBuffer({ length: SR * (secs + LEAD), sampleRate: SR })
      b.getChannelData(0)[SR * LEAD] = amp
      return b
    }
    const magAt = (h, f) => {
      let re = 0
      let im = 0
      for (let i = 0; i < h.length; i++) {
        re += h[i] * Math.cos((2 * Math.PI * f * i) / SR)
        im -= h[i] * Math.sin((2 * Math.PI * f * i) / SR)
      }
      return dbOf(Math.hypot(re, im))
    }
    const freqs = Array.from({ length: 52 }, (_, i) => 60 * Math.pow(2, i / 6))
    for (const s of SWEEPS) {
      const p = PEDALS.find((x) => x.id === s.pedal)
      if (!p || (only && !only.includes(p.id))) continue
      const m = getModel('p:' + p.id)
      const { params, roles } = pedalParams(p)
      const d = params.find((x) => roles[x.id] === s.role)
      if (!d) {
        s.result = 'no control with that role'
        report.sweeps.push(s)
        continue
      }
      const base = defaultParams(m)
      const at = (t) => ({ ...base, [d.id]: d.min + t * (d.max - d.min) })
      const ts = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]
      const curve = []
      for (const t of ts) {
        if (s.metric === 'gain') {
          const y = await render(m, at(t), null, tone(1000, 3e-5, 0.5), 0.5)
          curve.push(+dbOf(rms(y.subarray(SR * 0.25)) / (3e-5 / Math.SQRT2)).toFixed(1))
        } else if (s.metric === 'corner' || s.metric === 'peak') {
          const resp = async (tt) => {
            const h = (await render(m, at(tt), null, impulse(1e-4, 0.25), 0.25 + LEAD)).subarray(SR * LEAD)
            return freqs.map((f) => magAt(h, f))
          }
          const r = await resp(t)
          if (s.metric === 'peak') curve.push(Math.round(freqs[r.indexOf(Math.max(...r))]))
          else {
            const r0 = await resp(0)
            const rel = r.map((v, k) => v - r0[k])
            const ref = Math.max(...rel.slice(0, 8))
            const i = rel.findIndex((v) => v < ref - 3)
            curve.push(i < 0 ? 20000 : Math.round(freqs[i]))
          }
        } else if (s.metric === 'delay') {
          const y = (await render(m, at(t), null, impulse(0.5, 1.2), 1.2 + LEAD)).subarray(SR * LEAD)
          let best = 0
          let bi = 0
          for (let i = Math.round(SR * 0.008); i < y.length; i++)
            if (Math.abs(y[i]) > best) {
              best = Math.abs(y[i])
              bi = i
            }
          curve.push(+((bi / SR) * 1000).toFixed(1))
        }
      }
      s.ts = ts
      s.curve = curve
      if (s.metric === 'gain') {
        s.measured = +(curve[curve.length - 1] - curve[0]).toFixed(1)
        s.pass = Math.abs(s.measured - s.span) <= s.tol
      } else {
        s.measured = s.at.map((t) => curve[ts.indexOf(t)])
        s.pass = s.measured.every((v, i) => Math.abs(v - s.expect[i]) <= s.expect[i] * s.tol)
      }
      report.sweeps.push(s)
    }
    return report
  },
  { only, caps: Boolean(process.env.CAPS), SWEEPS },
)
await browser.close()

const dead = {}
const lines = []
let total = 0
let alive = 0
const aligned = { n: 0, ir: 0, bad: 0 }
for (const [kind, set] of [['dsp', res.dsp], ['cap', res.cap]]) {
  for (const [id, r] of Object.entries(set)) {
    if (r.err) {
      lines.push(`${kind} ERR ${id}: ${r.err}`)
      continue
    }
    if (r.nan) lines.push(`${kind} NaN ${id}`)
    if (r.split !== undefined) {
      aligned.ir++
      if (r.split) {
        aligned.bad++
        lines.push(`${kind} MISALIGNED ${id} impulse has a second path ${r.split} samples away`)
      }
    }
    if (r.level < -30) lines.push(`${kind} SILENT ${id} ${r.level.toFixed(1)} dB`)
    for (const c of r.controls) {
      if (c.lag !== undefined) {
        aligned.n++
        if (Math.abs(c.lag) > 16) {
          aligned.bad++
          lines.push(`${kind} MISALIGNED ${id}.${c.id} (${c.role}) wet vs dry ${c.lag} samples`)
        }
      }
      total++
      if (c.diff > -30) alive++
      else {
        lines.push(`${kind} DEAD ${id}.${c.id} (${c.role}) diff ${c.diff.toFixed(1)} dB`)
        dead[c.role] = (dead[c.role] ?? 0) + 1
      }
    }
  }
}
const roles = new Set(Object.values(res.dsp).flatMap((r) => (r.controls ?? []).map((c) => c.role)))
console.log(`controls tested ${total}, change the sound ${alive}, dead ${total - alive}`)
console.log(`wet/dry alignment: ${aligned.ir} impulse responses and ${aligned.n} blend/mix/dry/section controls checked, misaligned ${aligned.bad}`)
console.log(`roles seen ${roles.size}; dead by role ${JSON.stringify(dead)}`)
for (const s of res.sweeps) console.log(`sweep ${s.pedal}.${s.role} ${s.metric} ${JSON.stringify(s.curve)} measured ${JSON.stringify(s.measured)} vs ${s.span ?? JSON.stringify(s.expect)} ${s.pass ? 'PASS' : 'FAIL'} (${s.src})`)
writeFileSync(process.env.OUT ?? 'roles-report.json', JSON.stringify(res, null, 1))
writeFileSync((process.env.OUT ?? 'roles-report.json').replace(/\.json$/, '.txt'), lines.join('\n') + '\n')
if (process.env.STRICT && (total - alive > 0 || aligned.bad > 0 || res.sweeps.some((s) => !s.pass))) process.exit(1)
