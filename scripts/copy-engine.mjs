import { cpSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'neural-amp-modeler-wasm', 'dist', 'engine')
const out = join(root, 'public', 'engine')
mkdirSync(out, { recursive: true })
for (const f of ['nam-worklet.js', 'nam-engine.wasm']) cpSync(join(src, f), join(out, f))
