import raw from '../data/catalog.json'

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

export interface CatalogPedal {
  id: string
  brand: string
  name: string
  category: string
  widthIn: number
  heightIn: number
  px: [number, number]
  controls: Control[] | null
  dsp: { family: string; voicing: Voicing }
  captures: string[]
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
  pedals: CatalogPedal[]
  sounds: CatalogSound[]
}

const cat = raw as unknown as Catalog

const WIDTH_FIX: Record<string, number> = { 'klon-centaur': 4.6, 'tech21-sansamp-bass-driver': 4.75 }
for (const p of cat.pedals) {
  const w = WIDTH_FIX[p.id]
  if (w) {
    p.heightIn = +(p.heightIn * (w / p.widthIn)).toFixed(2)
    p.widthIn = w
  }
}

export const PEDALS = cat.pedals
export const SOUNDS = cat.sounds
export const PHOTO_CREDIT = cat.photoCredit
export const PEDAL_BY_ID = new Map(PEDALS.map((p) => [p.id, p]))
export const SOUND_BY_ID = new Map(SOUNDS.map((s) => [s.id, s]))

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

export const photoUrls = (id: string) => libraryUrls(`pedals/${id}.png`)

export const BRANDS = [...new Set(PEDALS.map((p) => p.brand))].sort((a, b) => a.localeCompare(b))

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
  if (!list.length) return undefined
  return [...list].sort((a, b) => captureScore(b) - captureScore(a))[0]
}
