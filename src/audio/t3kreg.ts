import type { CatalogSound } from './catalog'

export interface T3kModelRef {
  id: number
  name: string
  url: string
  size?: string
  arch?: string | number | null
}

const byRef = new Map<string, CatalogSound>()
const byGear = new Map<string, CatalogSound[]>()

export const t3kRef = (modelId: number) => `t3k:${modelId}`

export function registerT3k(gearId: string, models: T3kModelRef[], meta: { license?: string; creator?: string; url?: string; instrument?: 'guitar' | 'bass' }) {
  unregisterT3k(gearId)
  const list = models.map<CatalogSound>((m) => ({
    id: `t3k-${m.id}`,
    ref: t3kRef(m.id),
    kind: 'nam',
    gear: 'pedal',
    settings: m.name,
    instrument: meta.instrument ?? 'guitar',
    pedalId: gearId,
    license: meta.license ?? 'T3K',
    redistributable: false,
    attribution: meta.creator ?? '',
    author: meta.creator ?? '',
    sourceUrl: meta.url ?? '',
    pack: 'tone3000',
  }))
  byGear.set(gearId, list)
  for (const s of list) byRef.set(s.ref!, s)
}

export function unregisterT3k(gearId: string) {
  for (const s of byGear.get(gearId) ?? []) byRef.delete(s.ref!)
  byGear.delete(gearId)
}

export const t3kSound = (ref: string) => byRef.get(ref)
export const t3kPool = (gearId: string) => byGear.get(gearId) ?? []
