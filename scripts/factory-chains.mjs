// Resolves the factory presets exactly as the app does and writes their engine chain specs as JSON,
// for `rig noise` / `rig run --chain`. Sounds and IRs come from the app's library cache (or are downloaded
// into it); legacy pedal params come from `rig legacy-params`.
//
//   node scripts/factory-chains.mjs [out.json] [--cache <dir>] [--rig <path to rig binary>]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(name)
  if (i < 0) return def
  const v = args[i + 1]
  args.splice(i, 2)
  return v
}
const appCache = process.platform === 'darwin' ? join(homedir(), 'Library/Application Support/RIG/library/cache') : join(homedir(), '.local/share/RIG/library/cache')
const bass = args.includes('--bass-worship')
const worship = bass || args.includes('--worship')
if (worship) args.splice(args.indexOf(bass ? '--bass-worship' : '--worship'), 1)
const cache = resolve(opt('--cache', appCache))
const rig = resolve(opt('--rig', join(root, 'target/release/rig')))
const out = resolve(args[0] ?? join(root, 'target/factory-chains.json'))

const kindDir = (rel) => (rel.startsWith('sounds/ir/') ? 'irs' : 'sounds')

function fetchTo(urls, rel) {
  const dest = join(cache, kindDir(rel), rel)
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

const shim = `
export async function call(cmd, a) {
  if (cmd === 'library_fetch') return globalThis.__rigFetch(a.urls, a.rel)
  if (cmd === 'engine_legacy_params') return globalThis.__rigLegacy
  throw new Error('no ' + cmd)
}
const none = async () => () => {}
export const onFrame = none, onEngineEvent = none, onMenu = none, onSettingsChanged = none, onOpenFiles = none, onDeepLink = none
export const emit = async () => {}
`
globalThis.__rigFetch = async (urls, rel) => fetchTo(urls, rel)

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

try {
  const { factoryPresets } = await server.ssrLoadModule('/src/model/factory.ts')
  const resolveMod = await server.ssrLoadModule('/src/engine/resolve.ts')
  const { LEGACY_OF } = await server.ssrLoadModule('/src/engine/pedalSpec.ts')
  const legacy = JSON.parse(execFileSync(rig, ['legacy-params', ...new Set(Object.values(LEGACY_OF))], { encoding: 'utf8' }))
  globalThis.__rigLegacy = legacy
  resolveMod.setLegacyParams(legacy)
  const presets = await factoryPresets()
  const settle = async (p) => {
    for (let i = 0; i < 600; i++) {
      const r = resolveMod.resolveChain(p, 0, 0, {})
      if (!r.pending.length) return r
      await new Promise((res) => setTimeout(res, 100))
    }
    throw new Error(`${p.name}: still loading ${resolveMod.resolveChain(p, 0, 0, {}).pending.join(', ')}`)
  }
  const chains = []
  for (const p of presets) {
    if (worship && !p.id.startsWith(bass ? 'bass-worship-' : 'worship-')) continue
    if (worship) {
      for (const [index, scene] of p.scenes.entries()) {
        const apply = b => ({ ...b, on: scene[b.id] })
        const r = await settle({ ...p, pre: p.pre.map(apply), post: p.post.map(apply) })
        if (Object.keys(r.failed).length) throw new Error(JSON.stringify(r.failed))
        chains.push({ name: p.name, instrument: p.instrument, scene: index, ms: bass ? null : 60000 * p.post.find(b => b.beat).beat / p.tempo, initial: index === p.scene, spec: r.spec })
      }
      continue
    }
    const r = await settle(p)
    if (Object.keys(r.failed).length) throw new Error(`${p.name}: ${JSON.stringify(r.failed)}`)
    chains.push({ name: p.name, instrument: p.instrument, spec: r.spec })
  }
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(chains, null, 1))
  console.log(`${chains.length} chains -> ${out}`)
} finally {
  await server.close()
}
