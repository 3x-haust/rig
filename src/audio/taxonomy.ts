import raw from '../data/taxonomy.json'
import type { CatalogPedal } from './catalog'

export type Instrument = 'guitar' | 'bass' | 'both'
export type InstrumentMode = 'guitar' | 'bass'

interface Taxonomy {
  groups: { id: string; ko: string; subs: string[] }[]
  subs: { id: string; ko: string; group: string; legacy: string; tags: [string, string][] }[]
  pedals: Record<string, string[]>
}

const T = raw as unknown as Taxonomy

const SHORT_KO: Record<string, string> = {
  gate: '게이트',
  pitch: '피치',
  vibe: '유니바이브',
  'ring-mod': '링 모듈',
  lofi: '로파이',
  preamp: '프리앰프·DI',
  'amp-sim': '앰프 인 어 박스',
  'ir-cab': '캐비닛 시뮬',
  multi: '멀티',
  volume: '볼륨',
  compressor: '컴프',
  envelope: '오토와우',
  octave: '옥타버',
}

export const SUBS = [
  ...T.subs.map((s) => ({ ...s, ko: SHORT_KO[s.id] ?? s.ko })),
  { id: 'capture', ko: '캡처 파일', group: 'tone', legacy: 'utility', tags: [] as [string, string][] },
]
export const SUB_BY_ID = new Map(SUBS.map((s) => [s.id, s]))
export const GROUPS = T.groups.map((g) => (g.id === 'tone' ? { ...g, subs: [...g.subs, 'capture'] } : g))

const LEGACY_SUB: Record<string, string> = {
  'noise-gate': 'gate',
  'bass-preamp': 'preamp',
  vibrato: 'vibe',
}

export function subOf(p: CatalogPedal): string {
  const own = (p as CatalogPedal & { subcategory?: string }).subcategory
  if (own && SUB_BY_ID.has(own)) return own
  const tagged = T.pedals[p.id]?.[0]
  if (tagged && SUB_BY_ID.has(tagged)) return tagged
  const legacy = LEGACY_SUB[p.category] ?? p.category
  return SUB_BY_ID.has(legacy) ? legacy : 'utility'
}

export function instrumentOf(p: CatalogPedal): Instrument {
  const own = (p as CatalogPedal & { instrument?: Instrument }).instrument
  if (own) return own
  const tagged = T.pedals[p.id]?.[1] as Instrument | undefined
  if (tagged) return tagged
  return p.category === 'bass-preamp' || /\bbass\b/i.test(p.name) ? 'bass' : 'guitar'
}

export function tagsOf(p: CatalogPedal): string[] {
  const own = (p as CatalogPedal & { tags?: string[] }).tags
  return own ?? T.pedals[p.id]?.slice(2) ?? []
}

export function tagLabel(sub: string, tag: string) {
  return SUB_BY_ID.get(sub)?.tags.find(([id]) => id === tag)?.[1]
}

export const fitsMode = (inst: Instrument, mode: InstrumentMode | 'all') => mode === 'all' || inst === 'both' || inst === mode

const GROUP_COLOR: Record<string, string> = {
  drive: '#f3b23a',
  dynamics: '#c6d44a',
  filter: '#b27ff0',
  pitch: '#f07cc0',
  modulation: '#4fa6f5',
  ambience: '#46c873',
  tone: '#d9d2c2',
  multi: '#9ea5ab',
  utility: '#8d969c',
}

const SUB_COLOR: Record<string, string> = {
  reverb: '#3fcfc6',
  looper: '#7fd06a',
  capture: '#ff8a3a',
}

export const AMP_COLOR = '#ef5a43'
export const CAB_COLOR = '#c08a5a'

export function colorOfSub(sub: string) {
  return SUB_COLOR[sub] ?? GROUP_COLOR[SUB_BY_ID.get(sub)?.group ?? 'utility'] ?? '#8d969c'
}
