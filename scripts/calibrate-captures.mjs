// Measures every library capture a block can load, the way the app plays it (the model inside its host
// pedal's or amp's Around, every control at its default, the amp's loudness normalization) and writes its
// level trim to src/data/calibration.json, so each capture lands on its family's target loudness
// (`cal_target` in rig-dsp). `node scripts/check-capture-trims.mjs` fails when one is missing.
//
//   cargo build --release -p rig-cli
//   node scripts/calibrate-captures.mjs [--di <wav>] [--only id,id]
//
// Captures are downloaded into the app's library cache when missing (about 220 MB for all of them).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(name)
  return i < 0 ? def : args[i + 1]
}
const appCache = process.platform === 'darwin' ? join(homedir(), 'Library/Application Support/RIG/library/cache') : join(homedir(), '.local/share/RIG/library/cache')
const cache = resolve(opt('--cache', appCache))
const rig = resolve(opt('--rig', join(root, 'target/release/rig')))
const di = resolve(opt('--di', join(cache, 'sounds/di/brit-guitar.wav')))
const only = opt('--only', null)?.split(',')
const SECONDS = 8

function fetchTo(urls, rel) {
  const dest = join(cache, rel.startsWith('sounds/ir/') ? 'irs' : 'sounds', rel)
  if (existsSync(dest)) return dest
  mkdirSync(dirname(dest), { recursive: true })
  for (const u of urls) {
    try {
      execFileSync('curl', ['-fsSL', '--max-time', '120', '-o', dest, u], { stdio: 'ignore' })
      return dest
    } catch {
      continue
    }
  }
  throw new Error(`download failed: ${rel}`)
}
globalThis.__rigFetch = async (urls, rel) => fetchTo(urls, rel)

const shim = `
export async function call(cmd, a) {
  if (cmd === 'library_fetch') return globalThis.__rigFetch(a.urls, a.rel)
  if (cmd === 'engine_legacy_params') return {}
  throw new Error('no ' + cmd)
}
const none = async () => () => {}
export const onFrame = none, onEngineEvent = none, onMenu = none, onSettingsChanged = none, onOpenFiles = none, onDeepLink = none
export const emit = async () => {}
`

const server = await createServer({
  root,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  plugins: [
    {
      name: 'rig-bridge-shim',
      enforce: 'pre',
      resolveId(id, importer) {
        if (!/bridge(\.ts)?$/.test(id) || !importer) return
        if (resolve(dirname(importer), id).replace(/\.ts$/, '') === join(root, 'src/engine/bridge')) return '\0rig-bridge'
      },
      load(id) {
        if (id === '\0rig-bridge') return shim
      },
    },
  ],
})

const calFile = join(root, 'src/data/calibration.json')
const cal = JSON.parse(readFileSync(calFile, 'utf8'))
try {
  const cat = await server.ssrLoadModule('/src/gear/catalog.ts')
  const { pedalSpec } = await server.ssrLoadModule('/src/engine/pedalSpec.ts')
  const { isDrive } = await server.ssrLoadModule('/src/engine/roles.ts')
  const { makeBlock, normalizePreset } = await server.ssrLoadModule('/src/model/ops.ts')
  const { resolveChain } = await server.ssrLoadModule('/src/engine/resolve.ts')
  const target = (fam) => (isDrive(fam) ? 4 : fam === 'compressor' ? 2 : ['volume', 'wah', 'noise-gate'].includes(fam) ? 0 : 0.5)

  const rows = (await cat.loadRows()).filter((r) => r.kind !== 'cab')
  await cat.ensureGear(rows.map((r) => r.id))
  const owner = new Map()
  for (const r of rows) for (const c of cat.PEDAL_BY_ID.get(r.id)?.captures ?? []) if (!owner.has(c)) owner.set(c, r.id)
  const host = (snd) => {
    if (snd.gear === 'pedal') return snd.pedalId ?? owner.get(snd.id) ?? 'box:pedal'
    return owner.get(snd.id) ?? (snd.instrument === 'bass' || snd.gear === 'bass' ? 'amp:ampeg-svt-cl' : 'amp:marshall-jcm800-2203')
  }
  const loadable = cat.SOUNDS.filter((s) => s.kind !== 'ir' && !s.manual && (s.path || s.url)).map((s) => s.id)
  const ids = [...new Set([...loadable, ...Object.keys(cal.capture)])].filter((id) => cat.SOUND_BY_ID.get(id) && host(cat.SOUND_BY_ID.get(id)) && (!only || only.includes(id)))
  const hostless = loadable.filter((id) => !host(cat.SOUND_BY_ID.get(id)))
  if (hostless.length) throw new Error(`no gear to measure these captures in: ${hostless.join(', ')}`)
  await cat.ensureGear(['amp:ampeg-svt-cl', 'amp:marshall-jcm800-2203', ...ids.map((id) => host(cat.SOUND_BY_ID.get(id)))])
  const chains = []
  const families = {}
  for (const id of ids) {
    const gear = host(cat.SOUND_BY_ID.get(id))
    const box = gear === 'box:pedal'
    const p = cat.PEDAL_BY_ID.get(gear)
    if (!p && !box) {
      console.log(`skip ${id}: no gear ${gear}`)
      continue
    }
    const amp = cat.kindOf(gear) === 'amp'
    const block = makeBlock(gear, {}, true, { type: 'capture', id })
    const preset = normalizePreset({ name: id, pre: amp ? [] : [block], amp: amp ? block : makeBlock('box:amp'), cab: makeBlock('cab:marshall-1960a') })
    let r = resolveChain(preset, 0, 0, {})
    for (let i = 0; i < 600 && r.pending.length; i++) {
      await new Promise((res) => setTimeout(res, 100))
      r = resolveChain(preset, 0, 0, {})
    }
    if (r.pending.length || Object.keys(r.failed).length) {
      console.log(`skip ${id}: ${r.pending.length ? 'still loading' : JSON.stringify(r.failed)}`)
      continue
    }
    const keep = (b) => b && b.id.startsWith(block.id) && !b.id.endsWith(':cal')
    const spec = { ...r.spec, pre: r.spec.pre.filter(keep), amp: keep(r.spec.amp) ? r.spec.amp : null, cab: null, post: r.spec.post.filter(keep), masterDb: 0, inputGainDb: 0 }
    families[id] = box ? (/comp/i.test(cat.SOUND_BY_ID.get(id).model ?? '') ? 'compressor' : 'overdrive-soft') : pedalSpec(p).family
    chains.push({ name: id, spec })
  }
  const chainFile = join(tmpdir(), 'rig-capture-chains.json')
  const outFile = join(tmpdir(), 'rig-capture-levels.json')
  writeFileSync(chainFile, JSON.stringify(chains))
  execFileSync(rig, ['noise', '--chains', chainFile, '--di', di, '--di-seconds', String(SECONDS), '--json', outFile], { stdio: ['ignore', 'ignore', 'inherit'] })
  const levels = JSON.parse(readFileSync(outFile, 'utf8'))
  const report = []
  for (const row of levels) {
    const next = Math.round(Math.max(-30, Math.min(30, target(families[row.name]) - row.di_gain_db)) * 10) / 10
    const prev = cal.capture[row.name]
    if (Math.abs(next - prev) >= 1) report.push(`${row.name} ${families[row.name]}: ${prev} -> ${next}`)
    cal.capture[row.name] = next
  }
  if (!only) {
    const all = Object.entries(cal.capture).filter(([k]) => !k.startsWith('builtin:')).map(([, v]) => v).sort((a, b) => a - b)
    cal.captureDefault = all[Math.floor(all.length / 2)]
  }
  writeFileSync(calFile, JSON.stringify(cal, null, 0).replace(/,"/g, ',\n"'))
  console.log(report.join('\n'))
  console.log(`${levels.length} captures measured, ${report.length} moved by 1 dB or more; captureDefault ${cal.captureDefault}`)
} finally {
  await server.close()
}
