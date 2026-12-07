import { detectFormat } from 'rig-engine'
import type { AssetData, AssetKind } from './types'
import { toMono } from './ir'
import { FORMAT_LABEL, SOUNDS, libraryUrls, type CatalogSound } from './catalog'

const GH = 'https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/refs/heads/main/ui/public'

export interface AssetRef {
  id: string
  kind: AssetKind
  name: string
  maker?: string
  source: 'builtin' | 'tone3000' | 'local' | 'library'
  group?: 'amp' | 'cab' | 'reverb' | 'pedal' | 'full-rig' | 'preamp' | 'other'
  url?: string
  urls?: string[]
  format?: string
  instrument?: 'guitar' | 'bass'
  attribution?: string
  sourceUrl?: string
  manual?: boolean
  conditioning?: string[]
  settings?: string
  pedalId?: string
  toneId?: number
  modelId?: number
  author?: string
  toneUrl?: string
  license?: string
  image?: string
  addedAt?: number
}

export const BUILTIN: AssetRef[] = [
  { id: 'builtin:nam:deluxe', kind: 'nam', name: 'Deluxe Reverb', maker: 'Fender', group: 'amp', source: 'builtin', url: `${GH}/models/deluxe-a2.nam` },
  { id: 'builtin:nam:jcm', kind: 'nam', name: 'JCM800', maker: 'Marshall', group: 'amp', source: 'builtin', url: `${GH}/models/jcm.nam` },
  { id: 'builtin:nam:ac10', kind: 'nam', name: 'AC10', maker: 'Vox', group: 'amp', source: 'builtin', url: `${GH}/models/ac10.nam` },
  { id: 'builtin:nam:dumble', kind: 'nam', name: 'Overdrive Special', maker: 'Dumble', group: 'amp', source: 'builtin', url: `${GH}/models/dumble.nam` },
  { id: 'builtin:nam:ampeg', kind: 'nam', name: 'V-2', maker: 'Ampeg', group: 'amp', source: 'builtin', url: `${GH}/models/ampeg.nam` },
  { id: 'builtin:nam:5153', kind: 'nam', name: '5153 (Boosted)', maker: 'EVH', group: 'amp', source: 'builtin', url: `${GH}/models/5153.nam` },
  { id: 'builtin:nam:jc', kind: 'nam', name: 'JC-120 Jazz Chorus', maker: 'Roland', group: 'amp', source: 'builtin', url: `${GH}/models/jc.nam` },
  { id: 'builtin:ir:mesa', kind: 'ir', name: '4x12 Rectifier OS', maker: 'Mesa/Boogie', group: 'cab', source: 'builtin', url: `${GH}/irs/mesa.wav` },
  { id: 'builtin:ir:celestion', kind: 'ir', name: 'G12 Vintage 30', maker: 'Celestion', group: 'cab', source: 'builtin', url: `${GH}/irs/celestion.wav` },
  { id: 'builtin:ir:eminence', kind: 'ir', name: 'Governor', maker: 'Eminence', group: 'cab', source: 'builtin', url: `${GH}/irs/eminence.wav` },
  { id: 'builtin:ir:ampeg', kind: 'ir', name: '8x10 SVT', maker: 'Ampeg', group: 'cab', source: 'builtin', url: `${GH}/irs/ampeg.wav` },
  { id: 'builtin:ir:plate', kind: 'ir', name: '140 Plate', maker: 'EMT', group: 'reverb', source: 'builtin', url: `${GH}/irs/plate.wav` },
  { id: 'builtin:ir:spring', kind: 'ir', name: 'Spring Tank', maker: 'Fender', group: 'reverb', source: 'builtin', url: `${GH}/irs/spring.wav` },
]

const GEAR_GROUP: Record<CatalogSound['gear'], NonNullable<AssetRef['group']>> = {
  amp: 'amp',
  'amp+cab': 'full-rig',
  pedal: 'pedal',
  preamp: 'preamp',
  bass: 'amp',
  'cab-ir': 'cab',
  'reverb-ir': 'reverb',
}

export function soundRef(s: CatalogSound): AssetRef {
  const urls = s.path ? libraryUrls(s.path) : s.url && !s.manual ? [s.url] : []
  return {
    id: `lib:${s.id}`,
    kind: s.kind === 'ir' ? 'ir' : 'nam',
    format: FORMAT_LABEL[s.kind],
    name: s.model ? `${s.model}${s.settings && s.settings !== s.model ? ` · ${s.settings}` : ''}` : s.settings || s.id,
    maker: s.brand,
    source: 'library',
    group: GEAR_GROUP[s.gear],
    url: urls[0],
    urls,
    instrument: s.gear === 'bass' ? 'bass' : s.instrument,
    author: s.author,
    license: s.license,
    attribution: s.attribution,
    sourceUrl: s.sourceUrl,
    manual: Boolean(s.manual) || urls.length === 0,
    conditioning: s.conditioning,
    settings: s.settings,
    pedalId: s.pedalId,
  }
}

export const LIBRARY: AssetRef[] = SOUNDS.map(soundRef)

const DI_NAMES = [
  'Brit - Guitar',
  'Cream - Guitar',
  'Mayer - Guitar',
  'Hotrod - Guitar',
  'Power - Guitar',
  'Pop Punk - Guitar',
  'Groove Thrash - Guitar',
  'Metalcore - Guitar',
  'Hammer Lead - Guitar',
  'Slide Lead - Guitar',
  'Jazz Trot - Guitar',
  'Smooth - Guitar',
  'Celestial - Guitar',
  'Stroke - Guitar',
  'Pluck - Guitar',
  'Downtown - Bass',
  "Drivin' - Bass",
  'Garden - Bass',
  "Rollin' - Bass",
  "Smokin' - Bass",
]

export const DI_CLIPS = DI_NAMES.map((n) => ({ name: n, url: `${GH}/inputs/${encodeURIComponent(n)}.wav` }))

const DB_NAME = 'rig'
const STORE = 'files'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      if (!db.objectStoreNames.contains('refs')) db.createObjectStore('refs')
      if (!db.objectStoreNames.contains('links')) db.createObjectStore('links')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode)
    const r = fn(t.objectStore(store))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export const fileStore = {
  get: (id: string) => tx<ArrayBuffer | string | undefined>(STORE, 'readonly', (s) => s.get(id)),
  put: (id: string, data: ArrayBuffer | string) => tx(STORE, 'readwrite', (s) => s.put(data, id)),
  del: (id: string) => tx(STORE, 'readwrite', (s) => s.delete(id)),
  keys: () => tx<IDBValidKey[]>(STORE, 'readonly', (s) => s.getAllKeys()),
}

export const refStore = {
  all: () => tx<AssetRef[]>('refs', 'readonly', (s) => s.getAll() as IDBRequest<AssetRef[]>),
  put: (r: AssetRef) => tx('refs', 'readwrite', (s) => s.put(r, r.id)),
  del: (id: string) => tx('refs', 'readwrite', (s) => s.delete(id)),
}

export const linkStore = {
  all: <T>() => tx<T[]>('links', 'readonly', (s) => s.getAll() as IDBRequest<T[]>),
  put: <T>(key: string, v: T) => tx('links', 'readwrite', (s) => s.put(v, key)),
  del: (key: string) => tx('links', 'readwrite', (s) => s.delete(key)),
}

const raw = new Map<string, Promise<ArrayBuffer | string>>()

async function fetchRaw(ref: AssetRef, t3kFetch?: (url: string) => Promise<Blob>): Promise<ArrayBuffer | string> {
  const cached = ref.source === 'tone3000' ? undefined : await fileStore.get(ref.id).catch(() => undefined)
  if (cached !== undefined) return cached
  let data: ArrayBuffer | string
  if (ref.source === 'tone3000') {
    if (!t3kFetch || !ref.url) throw new Error('TONE3000에 다시 연결해야 해요')
    const blob = await t3kFetch(ref.url)
    data = ref.kind === 'nam' ? await blob.text() : await blob.arrayBuffer()
  } else if (ref.url) {
    const urls = ref.urls?.length ? ref.urls : [ref.url]
    let res: Response | null = null
    let last = ''
    for (const u of urls) {
      try {
        const r = await fetch(u)
        if (r.ok) {
          res = r
          break
        }
        last = `${r.status}`
      } catch (e) {
        last = e instanceof Error ? e.message : String(e)
      }
    }
    if (!res) throw new Error(`불러오기 실패 (${last})`)
    data = ref.kind === 'nam' ? await res.text() : await res.arrayBuffer()
  } else {
    throw new Error('파일을 찾을 수 없어요')
  }
  if (ref.source !== 'tone3000') await fileStore.put(ref.id, data).catch(() => undefined)
  return data
}

const decoded = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer>>>()

export async function loadAsset(
  ctx: BaseAudioContext,
  ref: AssetRef,
  t3kFetch?: (url: string) => Promise<Blob>,
): Promise<AssetData> {
  let p = raw.get(ref.id)
  if (!p) {
    p = fetchRaw(ref, t3kFetch)
    raw.set(ref.id, p)
    p.catch(() => raw.delete(ref.id))
  }
  const data = await p
  if (ref.kind === 'nam') {
    const json = typeof data === 'string' ? data : new TextDecoder().decode(data)
    return { kind: 'nam', json, name: ref.name, ref: ref.id }
  }
  let m = decoded.get(ctx)
  if (!m) {
    m = new Map()
    decoded.set(ctx, m)
  }
  let b = m.get(ref.id)
  if (!b) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data
    b = ctx.decodeAudioData(bytes.slice(0)).then((buf) => toMono(ctx, buf))
    m.set(ref.id, b)
    b.catch(() => m!.delete(ref.id))
  }
  return { kind: 'ir', buffer: await b, ref: ref.id }
}

const FORMAT_NAME = { nam: 'NAM', aidax: 'AIDA-X', proteus: 'Proteus' } as const

export async function importLocalFile(file: File): Promise<AssetRef> {
  const lower = file.name.toLowerCase()
  const kind: AssetKind | null = /\.(nam|json|aidax)$/.test(lower) ? 'nam' : lower.endsWith('.wav') ? 'ir' : null
  if (!kind) throw new Error('.nam · .json(AIDA-X, Proteus) · .wav 파일만 넣을 수 있어요')
  const id = `local:${kind}:${crypto.randomUUID()}`
  const data = kind === 'nam' ? await file.text() : await file.arrayBuffer()
  let format: string | undefined
  if (kind === 'nam') {
    const f = detectFormat(data as string)
    if (!f) throw new Error(`${file.name}: 모르는 형식이에요 (NAM · AIDA-X · Proteus만 돼요)`)
    format = FORMAT_NAME[f]
  }
  await fileStore.put(id, data)
  const ref: AssetRef = {
    id,
    kind,
    format: format ?? 'IR',
    name: file.name.replace(/\.(nam|wav|json|aidax)$/i, ''),
    source: 'local',
    group: kind === 'nam' ? 'amp' : 'cab',
    addedAt: Date.now(),
  }
  await refStore.put(ref)
  return ref
}
