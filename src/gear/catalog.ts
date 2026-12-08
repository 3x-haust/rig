import raw from '../data/catalog.json'
import core from '../data/gear-core.json'
import { SHARDS, shardOf as gearShard } from './shard'

export type ControlType = 'knob' | 'switch' | 'button' | 'footswitch' | 'led' | 'treadle' | 'display' | 'slider'

export interface Control {
  type: ControlType
  label: string
  param?: string
  x: number
  y: number
  d?: number
  w?: number
  h?: number
  positions?: number
  options?: string[]
  orientation?: 'vertical' | 'horizontal'
  angle?: number
  sweep?: number
  angles?: number[]
  color?: string
  value?: number
}

export type Voicing = Record<string, number | string | boolean | number[] | string[] | undefined>

export type GearKind = 'pedal' | 'amp' | 'cab'

export interface CatalogPedal {
  id: string
  kind?: GearKind
  brand: string
  name: string
  category: string
  subcategory?: string
  instrument?: 'guitar' | 'bass' | 'both'
  tags?: string[]
  widthIn: number
  heightIn: number
  px: [number, number]
  controls: Control[] | null
  dsp: { family: string; voicing: Voicing }
  captures: string[]
  alt?: string
  rig?: string[]
  cal?: number
}

export interface GearRow {
  id: string
  kind: GearKind
  brand: string
  name: string
  sub: string
  inst: 'guitar' | 'bass' | 'both'
  tags: string[]
  caps: number
  photo: boolean
}

export interface CatalogSound {
  id: string
  kind: 'nam' | 'aidax' | 'proteus' | 'ir'
  gear: 'amp' | 'amp+cab' | 'pedal' | 'preamp' | 'bass' | 'cab-ir' | 'reverb-ir'
  brand?: string
  model?: string
  settings?: string
  instrument: 'guitar' | 'bass'
  path?: string
  url?: string
  manual?: true
  sampleRate?: number
  architecture?: string
  conditioning?: string[]
  pedalId?: string
  clone?: true
  license: string
  redistributable: boolean
  attribution: string
  author: string
  sourceUrl: string
  pack: string
  bytes?: number
  ref?: string
}

interface Catalog {
  cdn: { primary: string; shards: Record<string, string>; fallback: string }
  photoCredit: string
  gearCredits: string[]
  shards: number
  sounds: CatalogSound[]
}

const cat = raw as unknown as Catalog
if (cat.shards !== SHARDS) console.warn('catalog shards out of date: run scripts/sync-catalog.mjs')

const WIDTH_FIX: Record<string, number> = { 'klon-centaur': 4.6, 'tech21-sansamp-bass-driver': 4.75 }

export const SOUNDS = cat.sounds
export const PHOTO_CREDIT = cat.photoCredit
export const GEAR_CREDITS = cat.gearCredits ?? []
export const PEDAL_BY_ID = new Map<string, CatalogPedal>()
export const SOUND_BY_ID = new Map(SOUNDS.map((s) => [s.id, s]))

export const kindOf = (id: string): GearKind => (id.startsWith('amp:') ? 'amp' : id.startsWith('cab:') ? 'cab' : 'pedal')

const files = import.meta.glob<{ default: Record<string, CatalogPedal> }>('../data/gear/*.json')
const pending = new Map<number, Promise<void>>()
const gearListeners = new Set<() => void>()
let gearVersion = 0

function addGear(list: Record<string, CatalogPedal>) {
  for (const p of Object.values(list)) {
    const w = WIDTH_FIX[p.id]
    if (w) {
      p.heightIn = +(p.heightIn * (w / p.widthIn)).toFixed(2)
      p.widthIn = w
    }
    PEDAL_BY_ID.set(p.id, p)
  }
}
addGear(core as unknown as Record<string, CatalogPedal>)

function loadShard(n: number) {
  let hit = pending.get(n)
  if (!hit) {
    const f = files[`../data/gear/${String(n).padStart(2, '0')}.json`]
    hit = (f ? f() : Promise.resolve({ default: {} })).then((m) => {
      addGear(m.default as Record<string, CatalogPedal>)
      gearVersion++
      gearListeners.forEach((l) => l())
    })
    hit.catch(() => pending.delete(n))
    pending.set(n, hit)
  }
  return hit
}

export const gearReady = (id: string) => PEDAL_BY_ID.has(id)

export async function ensureGear(ids: Iterable<string>) {
  const need = new Set<number>()
  for (const id of ids) if (id && !PEDAL_BY_ID.has(id)) need.add(gearShard(id))
  await Promise.all([...need].map(loadShard))
}

export const onGear = (f: () => void) => {
  gearListeners.add(f)
  return () => gearListeners.delete(f)
}
export const gearStamp = () => gearVersion

type Row = [string, string, string, string, 'g' | 'b' | 'x', string[] | 0, number, 0 | 1]
let rows: Promise<GearRow[]> | null = null

export function loadRows() {
  rows ??= import('../data/browse.json').then((m) =>
    (m.default as unknown as Row[]).map(([id, brand, name, sub, inst, tags, caps, photo]) => ({
      id,
      kind: kindOf(id),
      brand,
      name,
      sub,
      inst: inst === 'g' ? 'guitar' : inst === 'b' ? 'bass' : 'both',
      tags: tags || [],
      caps,
      photo: Boolean(photo),
    })),
  )
  return rows
}

function shardOf(path: string) {
  const keys = Object.keys(cat.cdn.shards).filter((p) => path.startsWith(p))
  keys.sort((a, b) => b.length - a.length)
  return keys.length ? cat.cdn.shards[keys[0]] : 'main'
}

export function libraryUrls(path: string) {
  return [
    cat.cdn.primary.replace('{ref}', shardOf(path)).replace('{path}', path),
    cat.cdn.fallback.replace('{path}', path),
  ]
}

export const photoUrls = (id: string) => libraryUrls(id.startsWith('amp:') ? `amps/${id.slice(4)}.png` : id.startsWith('cab:') ? `cabs/${id.slice(4)}.png` : `pedals/${id}.png`)

export const CATEGORY_KO: Record<string, string> = {
  overdrive: '오버드라이브',
  distortion: '디스토션',
  fuzz: '퍼즈',
  boost: '부스트',
  compressor: '컴프',
  'noise-gate': '노이즈 게이트',
  wah: '와우',
  filter: '필터',
  eq: 'EQ',
  chorus: '코러스',
  phaser: '페이저',
  flanger: '플랜저',
  tremolo: '트레몰로',
  vibrato: '비브라토',
  delay: '딜레이',
  reverb: '리버브',
  octave: '옥타브',
  pitch: '피치',
  synth: '신스',
  volume: '볼륨',
  'bass-preamp': '베이스 프리앰프',
  preamp: '프리앰프',
  'amp-sim': '앰프 시뮬',
  multi: '멀티',
  looper: '루퍼',
  tuner: '튜너',
  utility: '기타',
}

export const CATEGORY_ORDER = Object.keys(CATEGORY_KO)

export const FORMAT_LABEL: Record<CatalogSound['kind'], string> = { nam: 'NAM', aidax: 'AIDA-X', proteus: 'Proteus', ir: 'IR' }

const captureScore = (s: CatalogSound) => {
  let v = 0
  if (s.manual) v -= 100
  if (!s.path && !s.url) v -= 100
  if (s.conditioning?.length) v += 20 + s.conditioning.length
  if (s.kind === 'nam') v += 10
  const n = `${s.id} ${s.settings ?? ''}`.toLowerCase()
  if (/feather|nano/.test(n)) v -= 4
  if (/lite/.test(n)) v -= 2
  if (/std|standard/.test(n)) v += 1
  if (s.clone) v -= 1
  return v
}

export function capturesOf(p: CatalogPedal) {
  return p.captures.map((id) => SOUND_BY_ID.get(id)).filter((s): s is CatalogSound => Boolean(s && !s.manual && (s.path || s.url)))
}

export function defaultCapture(p: CatalogPedal): CatalogSound | undefined {
  const list = capturesOf(p)
  if (!list.length) return p.alt ? SOUND_BY_ID.get(p.alt) : undefined
  return [...list].sort((a, b) => captureScore(b) - captureScore(a))[0]
}
