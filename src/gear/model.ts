import { PEDAL_BY_ID, SOUND_BY_ID, capturesOf, defaultCapture, kindOf, type CatalogPedal, type CatalogSound, type Control } from './catalog'
import { familyOf, pedalParams, controlIds, type Family } from './params'
import { AMP_COLOR, CAB_COLOR, SUB_BY_ID, VOICING_BY_ID, CAB_TAG_KO, colorOfSub, subOf } from './taxonomy'
import type { ParamDef } from './types'
import type { Block, SoundRef } from '../model/types'
import type { ModelInfo } from '../engine/contract'

export const BOX_PEDAL = 'box:pedal'
export const BOX_AMP = 'box:amp'
export const CAPTURE_COLOR = '#ff8a3a'

export type GearKind = 'pedal' | 'amp' | 'cab' | 'box'

export interface GearInfo {
  id: string
  kind: GearKind
  brand: string
  name: string
  sub: string
  subKo: string
  color: string
  widthIn: number
  heightIn: number
  pedal?: CatalogPedal
  photoKnobs: boolean
}

const BOX: Record<string, Omit<GearInfo, 'id'>> = {
  [BOX_PEDAL]: { kind: 'box', brand: '', name: '캡처 파일', sub: 'capture', subKo: '캡처 파일', color: CAPTURE_COLOR, widthIn: 2.9, heightIn: 4.9, photoKnobs: false },
  [BOX_AMP]: { kind: 'box', brand: '', name: '캡처 파일', sub: 'capture', subKo: '캡처 파일', color: CAPTURE_COLOR, widthIn: 20, heightIn: 9, photoKnobs: false },
}

export const isBox = (id: string) => id.startsWith('box:')

export function gearInfo(id: string): GearInfo | null {
  const box = BOX[id]
  if (box) return { id, ...box }
  const p = PEDAL_BY_ID.get(id)
  if (!p) return null
  const kind = p.kind ?? kindOf(id)
  const heightIn = (p.widthIn * p.px[1]) / p.px[0]
  if (kind === 'amp') {
    const v = VOICING_BY_ID.get(p.subcategory ?? '')
    return { id, kind, brand: p.brand, name: p.name, sub: 'amp', subKo: v?.ko ? `앰프 · ${v.ko}` : '앰프', color: AMP_COLOR, widthIn: p.widthIn, heightIn, pedal: p, photoKnobs: Boolean(p.controls?.some((c) => c.type === 'knob')) }
  }
  if (kind === 'cab') {
    const tag = p.tags?.map((t) => CAB_TAG_KO.get(t)).filter(Boolean)[0]
    return { id, kind, brand: p.brand, name: p.name, sub: 'cab', subKo: `캐비닛 ${p.subcategory ?? ''}${tag ? ` · ${tag}` : ''}`.trim(), color: CAB_COLOR, widthIn: p.widthIn, heightIn, pedal: p, photoKnobs: false }
  }
  const sub = subOf(p)
  return { id, kind: 'pedal', brand: p.brand, name: p.name, sub, subKo: SUB_BY_ID.get(sub)?.ko ?? sub, color: colorOfSub(sub), widthIn: p.widthIn, heightIn, pedal: p, photoKnobs: Boolean(p.controls?.length) }
}

const k = (id: string, label: string, def = 5, extra: Partial<ParamDef> = {}): ParamDef => ({ id, label, min: 0, max: 10, default: def, step: 0.1, ...extra })
const db = (id: string, label: string, lo = -12, hi = 12, def = 0): ParamDef => ({ id, label, min: lo, max: hi, default: def, step: 0.1, unit: 'dB' })
const hz = (id: string, label: string, lo: number, hi: number, def: number): ParamDef => ({ id, label, min: lo, max: hi, default: def, step: 1, unit: 'Hz', taper: 'log' })

export const AMP_STD: ParamDef[] = [k('gain', 'GAIN'), k('bass', 'BASS'), k('mid', 'MID'), k('treble', 'TREBLE'), k('presence', 'PRESENCE'), k('master', 'MASTER', 6)]
export const AMP_EXTRA: ParamDef[] = [db('x_input', '입력'), k('x_gate', '게이트', 0)]
export const CAB_PARAMS: ParamDef[] = [hz('lowcut', '로우컷', 20, 300, 80), hz('highcut', '하이컷', 3000, 20000, 8000), db('level', '레벨')]
export const BOX_PRE: ParamDef[] = [db('x_input', '입력')]
export const BOX_POST: ParamDef[] = [db('x_bass', 'BASS'), db('x_mid', 'MID'), db('x_treble', 'TREBLE'), db('x_output', '출력')]

export interface BlockParams {
  defs: ParamDef[]
  roles: Record<string, string>
  controls: Map<string, Control>
  family: Family | null
  extras: Set<string>
  photo?: boolean
}

const cache = new Map<string, BlockParams>()

function rowOrder(defs: ParamDef[], controls: Map<string, Control>, H: number) {
  const pos = (d: ParamDef) => controls.get(d.id)
  return [...defs].sort((a, b) => {
    const ca = pos(a)
    const cb = pos(b)
    if (!ca || !cb) return ca ? -1 : cb ? 1 : 0
    const ra = Math.round((ca.y * H) / 0.6)
    const rb = Math.round((cb.y * H) / 0.6)
    return ra - rb || ca.x - cb.x
  })
}

function gearParams(g: GearInfo): BlockParams {
  const hit = cache.get(g.id)
  if (hit) return hit
  let out: BlockParams
  if (g.kind === 'cab') out = { defs: CAB_PARAMS, roles: { lowcut: 'hpf', highcut: 'lpf', level: 'level' }, controls: new Map(), family: null, extras: new Set() }
  else if (g.kind === 'box') out = { defs: [...BOX_PRE, ...BOX_POST], roles: {}, controls: new Map(), family: null, extras: new Set([...BOX_PRE, ...BOX_POST].map((d) => d.id)) }
  else {
    const p = g.pedal!
    const pp = pedalParams(p)
    const fam = familyOf(p)
    if (g.kind === 'amp') {
      const knobs = pp.params.filter((d) => (d.kind ?? 'knob') === 'knob')
      const defs = knobs.length >= 2 ? rowOrder(pp.params, pp.controls, g.heightIn) : AMP_STD
      const roles = knobs.length >= 2 ? pp.roles : Object.fromEntries(AMP_STD.map((d) => [d.id, d.id]))
      out = { defs: [...defs, ...AMP_EXTRA], roles: { ...roles, x_input: 'input', x_gate: 'gate' }, controls: pp.controls, family: fam, extras: new Set(AMP_EXTRA.map((d) => d.id)), photo: knobs.length >= 2 }
    } else {
      out = { defs: rowOrder(pp.params, pp.controls, g.heightIn), roles: pp.roles, controls: pp.controls, family: fam, extras: new Set() }
    }
  }
  cache.set(g.id, out)
  return out
}

export function modelParamDefs(names: string[]): ParamDef[] {
  return names.map((n, i) => k(`m${i}`, n.toUpperCase().slice(0, 10), 5))
}

export function blockParams(b: Block, model?: ModelInfo | null): BlockParams {
  const g = gearInfo(b.gear)
  if (!g) return { defs: [], roles: {}, controls: new Map(), family: null, extras: new Set() }
  const base = gearParams(g)
  if (g.kind !== 'box') return base
  const names = model?.params.map((p) => p.name) ?? conditioningOf(b.sound)
  if (!names.length) return base
  const mdefs = modelParamDefs(names)
  return { ...base, defs: [...BOX_PRE, ...mdefs, ...BOX_POST], roles: Object.fromEntries(mdefs.map((d, i) => [d.id, names[i].toLowerCase()])) }
}

export function conditioningOf(s?: SoundRef): string[] {
  if (s?.type === 'capture') return SOUND_BY_ID.get(s.id)?.conditioning ?? []
  return []
}

export function defaultValues(b: Pick<Block, 'gear' | 'sound'>): Record<string, number> {
  const bp = blockParams({ id: '', on: true, values: {}, ...b })
  return Object.fromEntries(bp.defs.map((d) => [d.id, d.default]))
}

export function valueOf(b: Block, d: ParamDef) {
  return b.values[d.id] ?? d.default
}

export function defaultSound(gearId: string): SoundRef | undefined {
  const p = PEDAL_BY_ID.get(gearId)
  if (!p) return undefined
  if (p.kind === 'cab') return undefined
  const cap = defaultCapture(p)
  if (cap && !cap.manual && (cap.path || cap.url) && cap.kind !== 'ir') return { type: 'capture', id: cap.id }
  return p.kind === 'amp' ? undefined : { type: 'circuit' }
}

export function defaultIr(gearId: string): string | undefined {
  const p = PEDAL_BY_ID.get(gearId)
  if (p?.alt && SOUND_BY_ID.get(p.alt)?.kind === 'ir') return p.alt
  return undefined
}

export function soundLabel(b: Block): string {
  const g = gearInfo(b.gear)
  const s = b.sound
  if (g?.kind === 'cab') {
    const ir = b.ir ? irName(b.ir) : null
    return ir ? `IR · ${ir}` : 'IR 없음'
  }
  if (!s || s.type === 'circuit') {
    const caps = g?.pedal ? capturesOf(g.pedal).length : 0
    if (g?.kind === 'amp') return caps ? `앰프 캡처 ${caps}개` : '가까운 앰프 캡처'
    return caps ? `회로 · 캡처 ${caps}개 있음` : '회로'
  }
  if (s.type === 'capture') {
    const snd = SOUND_BY_ID.get(s.id)
    const fmt = snd ? FORMAT[snd.kind] : '캡처'
    const n = g?.pedal ? capturesOf(g.pedal).length : 0
    const mix = n > 1 && snd?.pedalId ? ` · 노브에 따라 ${n}개 섞음` : ''
    return `${fmt} 캡처${snd?.author ? ` · 만든 사람 ${shortAuthor(snd.author)}` : ''}${mix}`
  }
  if (s.type === 'file') return `내 캡처 · ${s.format}`
  return `TONE3000${s.author ? ` · 만든 사람 ${s.author}` : ''} · Powered by TONE3000`
}

const FORMAT: Record<CatalogSound['kind'], string> = { nam: 'NAM', aidax: 'AIDA-X', proteus: 'Proteus', ir: 'IR' }

const shortAuthor = (a: string) => (a.length > 24 ? `${a.slice(0, 23)}…` : a)

export function irName(ir: string) {
  if (ir.startsWith('file:')) return ir.slice(5).split('|')[1] ?? '내 IR'
  const s = SOUND_BY_ID.get(ir)
  if (!s) return ir
  return [s.model, s.settings].filter(Boolean).join(' · ')
}

export function shortName(name: string, max = 14) {
  const n = name.replace(/\s+(pedal|overdrive|distortion|delay|reverb|compressor)$/i, '').trim()
  return n.length > max ? `${n.slice(0, max - 1)}…` : n
}

export function gearTitle(b: Block) {
  const g = gearInfo(b.gear)
  if (!g) return { brand: '', name: b.gear, sub: '', subKo: '', color: '#8d969c', kind: 'pedal' as GearKind }
  if (g.kind === 'box') {
    const s = b.sound
    const name = s?.type === 'file' ? s.name : s?.type === 't3k' ? s.title : s?.type === 'capture' ? (SOUND_BY_ID.get(s.id)?.model ?? '캡처') : '캡처 파일'
    return { brand: s?.type === 'file' ? '내 캡처' : '', name, sub: g.sub, subKo: g.subKo, color: g.color, kind: g.kind }
  }
  return { brand: g.brand, name: g.name, sub: g.sub, subKo: g.subKo, color: g.color, kind: g.kind }
}

export function captionName(b: Block) {
  if (b.caption) return b.caption
  const t = gearTitle(b)
  return shortName(t.name.replace(/^'\d\d\s/, ''), 16)
}

export function photoControlIds(p: CatalogPedal) {
  return controlIds(p)
}

export const pedalNames: Record<string, string> = {
  'boss-bd2': '드라이브',
  'boss-ce2w': '코러스',
  'boss-dd8': '딜레이',
  'boss-rv6': '리버브',
  'strymon-bigsky': '앰비언스',
  'mxr-m87': '컴프레서',
  'darkglass-microtubes-b7k': '드라이브',
  'boss-ceb3': '코러스',
  LIFT: '부스트',
  WARM: '웜',
  PUNCH: '펀치',
  BODY: '바디',
}
