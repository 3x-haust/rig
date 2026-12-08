import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const STUB = 'rig-stub:tauri'

export async function resolve(spec, ctx, next) {
  if (spec.startsWith('@tauri-apps/')) return { url: STUB, shortCircuit: true }
  if ((spec.startsWith('.') || spec.startsWith('/')) && !/\.[cm]?[jt]sx?$|\.json$/.test(spec) && ctx.parentURL?.startsWith('file:')) {
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      const url = new URL(spec + ext, ctx.parentURL)
      if (existsSync(fileURLToPath(url))) return next(url.href, ctx)
    }
  }
  return next(spec, ctx)
}

export async function load(url, ctx, next) {
  if (url === STUB)
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export const invoke = (cmd, args) => globalThis.__rigInvoke(cmd, args); export const listen = async () => () => {}; export const emit = async () => {}',
    }
  if (url.endsWith('.json')) return { format: 'module', shortCircuit: true, source: `export default ${readFileSync(fileURLToPath(url), 'utf8')}` }
  if (url.endsWith('.ts')) {
    const src = readFileSync(fileURLToPath(url), 'utf8').replace(/import\.meta\.glob<.*?>\('[^']*'\)/g, '({})')
    return { format: 'module-typescript', shortCircuit: true, source: src }
  }
  return next(url, ctx)
}
