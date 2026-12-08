import type { CatalogPedal } from './catalog'
import { clamp } from './util'
import { familyOf, pedalParams, roleOf } from '../engine/roles'

export * from '../engine/roles'

export function remapParams(p: CatalogPedal, saved: Record<string, number>): Record<string, number> {
  const { params, roles } = pedalParams(p)
  const ids = new Set(params.map((d) => d.id))
  const stale = Object.keys(saved).filter((k) => !ids.has(k))
  if (!stale.length) return saved
  const fam = familyOf(p)
  const names = Object.keys(saved)
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(saved)) if (ids.has(k)) out[k] = v
  for (const k of stale) {
    const r = roleOf(fam, k, names)
    const d = params.find((x) => roles[x.id] === r && !(x.id in out))
    if (d) out[d.id] = clamp(saved[k], d.min, d.max)
  }
  return out
}
