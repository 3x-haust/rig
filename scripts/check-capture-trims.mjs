// Fails when a capture a block can load, or one a factory preset plays, has no level trim in
// src/data/calibration.json (it would fall back to captureDefault and play at the wrong loudness).
// Fix by running scripts/calibrate-captures.mjs.
//   node scripts/check-capture-trims.mjs
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const shim = `
export async function call(cmd) { throw new Error('no ' + cmd) }
const none = async () => () => {}
export const onFrame = none, onEngineEvent = none, onMenu = none, onSettingsChanged = none, onOpenFiles = none, onDeepLink = none
export const emit = async () => {}
`
const server = await createServer({
  root,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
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
let missing = []
try {
  const cal = JSON.parse(readFileSync(join(root, 'src/data/calibration.json'), 'utf8')).capture
  const cat = await server.ssrLoadModule('/src/gear/catalog.ts')
  const { factoryPresets } = await server.ssrLoadModule('/src/model/factory.ts')
  for (const p of await factoryPresets())
    for (const b of [...p.pre, p.amp, p.post].flat()) if (b?.sound?.type === 'capture' && !(b.sound.id in cal)) missing.push(`${p.name} ${b.gear}: ${b.sound.id}`)
  for (const s of cat.SOUNDS) if (s.kind !== 'ir' && !s.manual && (s.path || s.url) && !(s.id in cal)) missing.push(`library: ${s.id}`)
} finally {
  await server.close()
}
if (missing.length) {
  console.error(`${missing.length} captures without a level trim (run scripts/calibrate-captures.mjs):\n${missing.join('\n')}`)
  process.exit(1)
}
console.log('every loadable capture has a level trim')
