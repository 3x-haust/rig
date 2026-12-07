import type { BlockState, AssetStatus, Patch } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import type { ModelDef, ParamDef } from '../audio/types'
import { getModel } from '../audio/models'
import { AMP_COLOR, CAB_COLOR, SUB_BY_ID, colorOfSub, subOf } from '../audio/taxonomy'

export type Zone = 'pre' | 'loop'

const EXTRA_SUB: Record<string, string> = {
  'nam-capture': 'capture',
  'ir-reverb': 'reverb',
  'boss-fv500': 'volume',
  'isp-decimator': 'gate',
}

const CATEGORY_SUB: Record<string, string> = {
  drive: 'overdrive',
  dynamics: 'compressor',
  filter: 'filter',
  eq: 'eq',
  mod: 'chorus',
  delay: 'delay',
  reverb: 'reverb',
  utility: 'utility',
  capture: 'capture',
}

export function subOfDef(def: ModelDef): string {
  if (def.pedal) return subOf(def.pedal)
  return EXTRA_SUB[def.id] ?? CATEGORY_SUB[def.category] ?? 'utility'
}

export interface BlockInfo {
  kind: 'pedal' | 'amp' | 'cab'
  sub: string
  subKo: string
  color: string
  brand: string
  name: string
}

export function blockInfo(b: BlockState, asset?: AssetRef): BlockInfo {
  const def = getModel(b.model)
  if (!def) return { kind: 'pedal', sub: 'utility', subKo: '?', color: '#888', brand: '', name: b.model }
  const g = def.pedal
  if (def.category === 'amp') {
    const subKo = asset?.group === 'full-rig' ? '앰프+캐비닛' : '앰프'
    return g ? { kind: 'amp', sub: 'amp', subKo, color: AMP_COLOR, brand: g.brand, name: g.name } : { kind: 'amp', sub: 'amp', subKo, color: AMP_COLOR, brand: asset?.maker ?? '', name: asset?.name ?? '앰프 없음' }
  }
  if (def.category === 'cab')
    return g
      ? { kind: 'cab', sub: 'cab', subKo: `캐비닛 ${g.subcategory ?? ''}`.trim(), color: CAB_COLOR, brand: g.brand, name: g.name }
      : { kind: 'cab', sub: 'cab', subKo: '캐비닛', color: CAB_COLOR, brand: asset?.maker ?? '', name: asset?.name ?? '비어 있음' }
  const sub = subOfDef(def)
  const name = def.pedal ? def.pedal.name : def.id === 'nam-capture' && asset ? asset.name : def.name
  return { kind: 'pedal', sub, subKo: SUB_BY_ID.get(sub)?.ko ?? sub, color: colorOfSub(sub), brand: def.brand, name }
}

const AMP_ORDER = [/GAIN|DRIVE/, /BASS/, /MID/, /TREB/, /PRES/, /MASTER|VOL/]

export function paramsOf(def: ModelDef, status?: AssetStatus, asset?: AssetRef): ParamDef[] {
  const own = def.params
  if (def.pedal) {
    const amp = def.pedal.kind === 'amp'
    const rank = (p: ParamDef) => {
      const base = p.kind === 'switch' || p.kind === 'button' ? 20 : (p.options?.length ?? 0) > 0 ? 10 : 0
      if (!amp) return base
      const i = AMP_ORDER.findIndex((r) => r.test(p.label))
      return base + (i < 0 ? AMP_ORDER.length : i)
    }
    const seen = new Map<string, number>()
    return [...own]
      .sort((a, b) => rank(a) - rank(b))
      .map((p) => {
        const n = (seen.get(p.label) ?? 0) + 1
        seen.set(p.label, n)
        return n > 1 ? { ...p, label: `${p.label} ${n}` } : p
      })
  }
  const model = (status?.info?.params ?? []).map<ParamDef>((mp, i) => ({
    id: `m${i}`,
    label: (asset?.conditioning?.[i] ?? mp.name).toUpperCase().slice(0, 10),
    min: 0,
    max: 10,
    default: mp.default * 10,
    step: 0.1,
  }))
  return [...own, ...model]
}

export const chainOf = (p: Patch) => [...p.pre, p.amp, p.cab, ...p.loop]
export const stompsOf = (p: Patch) => [...p.pre, ...p.loop]

export function zoneOf(p: Patch, uid: string): Zone | 'amp' | 'cab' | null {
  if (p.amp.uid === uid) return 'amp'
  if (p.cab.uid === uid) return 'cab'
  if (p.pre.some((b) => b.uid === uid)) return 'pre'
  if (p.loop.some((b) => b.uid === uid)) return 'loop'
  return null
}

export function shortName(name: string, max = 12) {
  const n = name.replace(/\s+(pedal|overdrive|distortion|delay|reverb|compressor)$/i, '').trim()
  return n.length > max ? `${n.slice(0, max - 1)}…` : n
}
