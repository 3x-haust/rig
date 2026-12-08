// Writes crates/rig-dsp/tests/fixtures/capture-specs.json: the pedal spec of every amp and of every pedal
// with captures, for the test that the controls around a capture are neutral at their defaults.
//   node scripts/capture-specs.mjs
import { writeFileSync } from 'node:fs'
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
  const cat = await server.ssrLoadModule('/src/gear/catalog.ts')
  const { pedalSpec } = await server.ssrLoadModule('/src/engine/pedalSpec.ts')
  const rows = (await cat.loadRows()).filter((r) => r.kind !== 'cab')
  await cat.ensureGear(rows.map((r) => r.id))
  const specs = []
  for (const r of rows) {
    const p = cat.PEDAL_BY_ID.get(r.id)
    if (p && (cat.kindOf(r.id) === 'amp' || (p.captures ?? []).length)) specs.push(pedalSpec(p))
  }
  const out = join(root, 'crates/rig-dsp/tests/fixtures/capture-specs.json')
  writeFileSync(out, JSON.stringify({ specs }))
  console.log(`wrote ${out}: ${specs.length} specs`)
} finally {
  await server.close()
}
