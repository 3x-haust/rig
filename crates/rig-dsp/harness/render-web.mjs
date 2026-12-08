// Renders the web (Web Audio) implementation of every reference case offline in headless Chrome.
// node crates/rig-dsp/harness/render-web.mjs   (env: RIG, CACHE, PLAYWRIGHT, CHROMIUM, PORT, ONLY=substring,…)
// Needs the test signals first: cargo run --release -p rig-dsp --example fixtures -- signals
// IRS=1 dumps the reverb IRs instead (cache/web/irs) for the reverb calibration; SPECS=file writes only the pedal specs.
// RIG is the app checkout to serve (default: this repo, which needs its node_modules installed).
// Then: cargo run --release -p rig-dsp --example fixtures -- metrics
import { mkdirSync, readFileSync, writeFileSync, existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HOME = homedir()
const HARNESS = dirname(fileURLToPath(import.meta.url))
const RIG = process.env.RIG ?? join(HARNESS, '../../..')
const CACHE = process.env.CACHE ?? join(HOME, 'Personal/.cache/rig-dsp')
const PW = process.env.PLAYWRIGHT ?? join(HOME, 'Work/cache/pw-core/node_modules/playwright-core/index.mjs')
const CHROMIUM = process.env.CHROMIUM ?? join(HOME, 'Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell')
const PORT = Number(process.env.PORT ?? 5199)
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null

const vite = await import(join(RIG, 'node_modules/vite/dist/node/index.js'))
const react = (await import(join(RIG, 'node_modules/@vitejs/plugin-react/dist/index.js'))).default
const server = await vite.createServer({
  root: RIG,
  configFile: false,
  cacheDir: join(CACHE, 'vite'),
  plugins: [react()],
  optimizeDeps: { exclude: ['rig-engine'] },
  logLevel: 'warn',
  server: { port: PORT, strictPort: true, fs: { allow: [RIG, HARNESS, realpathSync(join(RIG, 'node_modules'))] } },
})
await server.listen()
const BASE = `http://localhost:${PORT}`
const PAGE = `/@fs${join(HARNESS, 'page.js')}`

const { chromium } = await import(PW)
const browser = await chromium.launch({ executablePath: CHROMIUM, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage()
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()))
page.on('pageerror', (e) => console.log('pageerror:', e.message))

const SIGNALS = ['imp', 'imp_long', 'sines', 'sweep', 'di', 'mod']
const sigB64 = Object.fromEntries(SIGNALS.map((s) => [s, readFileSync(join(CACHE, 'signals', `${s}.f32`)).toString('base64')]))

async function open() {
  await page.goto(`${BASE}/@fs${join(HARNESS, 'blank.html')}`)
  await page.evaluate(
    async ({ PAGE, sigB64 }) => {
      const m = await import(PAGE)
      for (const [k, v] of Object.entries(sigB64)) m.setSignal(k, v)
    },
    { PAGE, sigB64 },
  )
}

const t0 = Date.now()
await open()
if (process.env.IRS) {
  const irs = await page.evaluate(async (PAGE) => (await import(PAGE)).irData(), PAGE)
  mkdirSync(join(CACHE, 'web/irs'), { recursive: true })
  const meta = {}
  for (const [k, v] of Object.entries(irs)) {
    writeFileSync(join(CACHE, 'web/irs', `${k}.f32`), Buffer.from(v.data, 'base64'))
    meta[k] = { id: v.id, sampleRate: v.sampleRate, channels: v.channels, seconds: v.seconds, gainDb: v.gainDb }
  }
  writeFileSync(join(CACHE, 'web/irs/irs.json'), JSON.stringify(meta, null, 1))
  console.log(meta)
  await browser.close()
  await server.close()
  process.exit(0)
}
const plan = await page.evaluate(async (PAGE) => (await import(PAGE)).planCases(), PAGE)
if (process.env.SPECS) {
  writeFileSync(process.env.SPECS, JSON.stringify(plan.specs))
  await browser.close()
  await server.close()
  process.exit(0)
}
if (plan.missing.length) console.log('missing pedals:', plan.missing.join(' '))
const cases = ONLY ? plan.cases.filter((c) => ONLY.some((o) => c.id.includes(o))) : plan.cases
const outDir = join(CACHE, 'web/out')
mkdirSync(outDir, { recursive: true })
const done = []
const problems = []
for (let i = 0; i < cases.length; i++) {
  if (i > 0 && i % 60 === 0) await open()
  const c = cases[i]
  try {
    const r = await page.evaluate(async ({ PAGE, c }) => (await import(PAGE)).renderCase(c), { PAGE, c })
    const dir = join(outDir, c.id)
    mkdirSync(dir, { recursive: true })
    for (const [s, b64] of Object.entries(r.out)) writeFileSync(join(dir, `${s}.f32`), Buffer.from(b64, 'base64'))
    if (r.errors.length) problems.push(`${c.id}: ${r.errors.join('; ')}`)
    done.push(c)
  } catch (e) {
    problems.push(`${c.id}: ${e.message.split('\n')[0]}`)
  }
  process.stderr.write(`${i + 1}/${cases.length} ${c.id}                \r`)
}
const casesFile = join(CACHE, 'web/cases.json')
let all = done
if (ONLY && existsSync(casesFile)) {
  const prev = JSON.parse(readFileSync(casesFile, 'utf8')).cases.filter((c) => !done.some((d) => d.id === c.id))
  all = [...prev, ...done]
}
const used = new Set(all.filter((c) => c.pedal).map((c) => c.pedal))
const specs = Object.fromEntries(Object.entries(plan.specs).filter(([k]) => used.has(k)))
writeFileSync(casesFile, JSON.stringify({ cases: all, specs }))
console.log(`\n${done.length}/${cases.length} cases in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
writeFileSync(join(CACHE, 'web/problems.txt'), problems.join('\n'))
if (problems.length) console.log('problems:\n' + problems.join('\n'))
await browser.close()
await server.close()
