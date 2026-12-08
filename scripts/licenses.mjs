import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

const npm = new Map()
const visit = (name) => {
  if (npm.has(name)) return
  const file = join(root, 'node_modules', name, 'package.json')
  if (!existsSync(file)) return
  const p = JSON.parse(readFileSync(file, 'utf8'))
  npm.set(name, { name, version: p.version, license: typeof p.license === 'string' ? p.license : (p.license?.type ?? 'UNKNOWN') })
  for (const d of Object.keys(p.dependencies ?? {})) visit(d)
}
Object.keys(pkg.dependencies ?? {}).forEach(visit)

let cargo = []
try {
  const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--filter-platform', 'aarch64-apple-darwin', '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', join(root, 'src-tauri/Cargo.toml')], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, RUSTUP_TOOLCHAIN: 'stable' } }))
  const used = new Set()
  const byId = new Map(meta.resolve.nodes.map((n) => [n.id, n]))
  const walk = (id) => {
    if (used.has(id)) return
    used.add(id)
    for (const d of byId.get(id)?.deps ?? []) if (d.dep_kinds.some((k) => k.kind === null)) walk(d.pkg)
  }
  walk(meta.packages.find((p) => p.name === 'rig-app').id)
  cargo = meta.packages
    .filter((p) => used.has(p.id) && !p.source?.startsWith?.('path') && p.source)
    .map((p) => ({ name: p.name, version: p.version, license: p.license ?? 'UNKNOWN' }))
} catch (e) {
  console.warn('cargo metadata failed:', e.message)
}

const sort = (a, b) => a.name.localeCompare(b.name)
writeFileSync(join(root, 'src/data/licenses.json'), JSON.stringify({ npm: [...npm.values()].sort(sort), cargo: cargo.sort(sort) }) + '\n')
console.log(`licenses: ${npm.size} npm, ${cargo.length} cargo`)
