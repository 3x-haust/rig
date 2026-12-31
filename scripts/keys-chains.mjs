// Writes the engine chain of every stock keyboard preset, for the `keyboard_presets` test in src-tauri:
//   node scripts/keys-chains.mjs chains.json
import { writeFileSync } from 'node:fs'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  plugins: [{
    name: 'offline-chains', enforce: 'pre',
    resolveId: (id) => (id.endsWith('/bridge') ? '\0offline' : undefined),
    load: (id) => (id === '\0offline' ? 'export const call = async () => null' : undefined),
  }],
})
const { factoryPresets } = await server.ssrLoadModule('/src/model/factory.ts')
const { resolveChain } = await server.ssrLoadModule('/src/engine/resolve.ts')
const keys = (await factoryPresets()).filter((p) => p.layers)
writeFileSync(process.argv[2], JSON.stringify(keys.map((p) => [p.name, resolveChain(p, 0, 0, {}).spec])))
await server.close()
