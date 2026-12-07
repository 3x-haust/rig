import { useSyncExternalStore } from 'react'
import { fileStore, linkStore, type AssetRef } from '../audio/library'
import { registerT3k, t3kRef, unregisterT3k, type T3kModelRef } from '../audio/t3kreg'
import type { Model, Tone } from './types'

export interface T3kLink {
  gearId: string
  toneId: number
  title: string
  gear: string
  format: string
  creator?: string
  creatorUrl?: string
  url: string
  license?: string
  image?: string
  instrument?: 'guitar' | 'bass'
  models: T3kModelRef[]
  linkedAt: number
}

let links = new Map<string, T3kLink>()
let version = 0
const listeners = new Set<() => void>()
const emit = () => {
  version++
  listeners.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

const SIZE_RANK: Record<string, number> = { standard: 3, lite: 2, feather: 1, nano: 0 }

export function pickModels(models: Model[]): T3kModelRef[] {
  const best = new Map<string, Model>()
  for (const m of models) {
    const key = m.name.trim().toLowerCase()
    const prev = best.get(key)
    if (!prev || (SIZE_RANK[m.size] ?? 1) > (SIZE_RANK[prev.size] ?? 1)) best.set(key, m)
  }
  return [...best.values()].map((m) => ({ id: m.id, name: m.name, url: m.model_url, size: m.size, arch: m.architecture_version }))
}

export function linkFromTone(gearId: string, tone: Tone, models: Model[], instrument?: 'guitar' | 'bass'): T3kLink {
  return {
    gearId,
    toneId: tone.id,
    title: tone.title,
    gear: tone.gear,
    format: tone.format,
    creator: tone.user?.username,
    creatorUrl: tone.user?.url,
    url: tone.url,
    license: tone.license,
    image: tone.images?.[0],
    instrument,
    models: pickModels(models),
    linkedAt: Date.now(),
  }
}

function register(l: T3kLink) {
  registerT3k(l.gearId, l.models, { license: l.license, creator: l.creator, url: l.url, instrument: l.instrument })
}

let ready: Promise<void> | null = null

export function loadLinks() {
  ready ??= (async () => {
    const all = await linkStore.all<T3kLink>().catch(() => [] as T3kLink[])
    links = new Map(all.map((l) => [l.gearId, l]))
    links.forEach(register)
    emit()
    const keys = await fileStore.keys().catch(() => [] as IDBValidKey[])
    for (const k of keys) if (typeof k === 'string' && k.startsWith('t3k:')) await fileStore.del(k).catch(() => undefined)
  })()
  return ready
}

export async function saveLink(l: T3kLink) {
  links = new Map(links).set(l.gearId, l)
  register(l)
  emit()
  await linkStore.put(l.gearId, l)
}

export async function removeLink(gearId: string) {
  const next = new Map(links)
  next.delete(gearId)
  links = next
  unregisterT3k(gearId)
  emit()
  await linkStore.del(gearId)
}

export const linkFor = (gearId?: string) => (gearId ? links.get(gearId) : undefined)
export const allLinks = () => [...links.values()]

export function useLinks() {
  useSyncExternalStore(subscribe, () => version)
  return links
}

export function linkRefs(): AssetRef[] {
  return allLinks().flatMap((l) =>
    l.models.map<AssetRef>((m) => ({
      id: t3kRef(m.id),
      kind: l.format === 'ir' ? 'ir' : 'nam',
      name: l.models.length > 1 ? `${l.title} · ${m.name}` : l.title,
      source: 'tone3000',
      group: l.gear === 'amp' ? 'amp' : l.gear === 'full-rig' || l.gear === 'amp-cab' ? 'full-rig' : l.gear === 'cab' ? 'cab' : 'pedal',
      url: m.url,
      toneId: l.toneId,
      modelId: m.id,
      author: l.creator,
      toneUrl: l.url,
      license: l.license,
      image: l.image,
      pedalId: l.gearId,
      format: 'NAM',
    })),
  )
}

export function exportLinks() {
  const list = allLinks().map((l) => ({
    gearId: l.gearId,
    toneId: l.toneId,
    title: l.title,
    gear: l.gear,
    format: l.format,
    creator: l.creator,
    creatorUrl: l.creatorUrl,
    url: l.url,
    license: l.license,
    models: l.models.map((m) => ({ id: m.id, name: m.name, size: m.size })),
  }))
  return JSON.stringify({ version: 1, kind: 'rig-t3k-links', links: list }, null, 2)
}

export interface ImportedLink {
  gearId: string
  toneId: number
  title?: string
}

export function parseImport(text: string): ImportedLink[] {
  const j = JSON.parse(text) as { links?: ImportedLink[]; gear?: Record<string, { tones?: { toneId: number; title?: string }[] }> }
  if (Array.isArray(j.links)) return j.links.filter((l) => l && typeof l.gearId === 'string' && Number.isFinite(Number(l.toneId))).map((l) => ({ gearId: l.gearId, toneId: Number(l.toneId), title: l.title }))
  if (j.gear)
    return Object.entries(j.gear).flatMap(([gearId, g]) => (g.tones?.[0] ? [{ gearId, toneId: Number(g.tones[0].toneId), title: g.tones[0].title }] : []))
  throw new Error('RIG TONE3000 연결 파일이 아니에요')
}
