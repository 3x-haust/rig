import { useEffect, useState, useSyncExternalStore } from 'react'
import type { AssetRef } from '../audio/library'
import type { BlockState } from '../audio/rig'
import type { ModelDef, ParamDef } from '../audio/types'
import { PEDAL_BY_ID, ensureGear, gearStamp, loadRows, onGear, type GearRow } from '../audio/catalog'
import { getModel } from '../audio/models'
import { PEDAL_PREFIX } from '../audio/pedal'

const SPEAKER_MAKERS = /celestion|eminence|jensen|warehouse|weber|wgs|electro-?voice|ev\b|fane/i
const CAB_BY_SIZE: [RegExp, string][] = [
  [/8x10/, 'cab:ampeg-svt-810e'],
  [/4x10/, 'cab:ampeg-svt-410hlf'],
  [/1x15/, 'cab:ampeg-pf-115he'],
  [/2x12/, 'cab:two-rock-212'],
  [/1x12/, 'cab:orange-ppc112'],
  [/4x12/, 'cab:marshall-1960av'],
]
const CAB_DEFAULT = 'cab:marshall-1960av'

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const words = (s: string) =>
  norm(s)
    .split(' ')
    .filter((w) => w.length > 1 || /\d/.test(w))

let photoRows: Promise<GearRow[]> | null = null
const amps = () => (photoRows ??= loadRows().then((r) => r.filter((x) => x.photo && (x.kind === 'amp' || x.kind === 'cab'))))

function best(rows: GearRow[], kind: 'amp' | 'cab', a: AssetRef): string | undefined {
  const maker = norm(a.maker ?? '')
  const name = words(a.name.split(' · ')[0])
  let pick: GearRow | undefined
  let top = 0
  for (const r of rows) {
    if (r.kind !== kind) continue
    const brand = norm(r.brand)
    const same = maker && (brand === maker || brand.startsWith(maker) || maker.startsWith(brand))
    const have = words(r.name)
    let hit = 0
    for (const w of name) if (have.some((h) => h === w || (w.length > 2 && (h.startsWith(w) || w.startsWith(h))))) hit++
    const score = (same ? 10 : 0) + hit * 3 - have.length * 0.01
    if ((same || hit >= 2) && score > top) {
      top = score
      pick = r
    }
  }
  return pick?.id
}

const memo = new Map<string, string | null>()

async function resolve(kind: 'amp' | 'cab', a: AssetRef): Promise<string | null> {
  const key = `${kind}|${a.id}`
  if (memo.has(key)) return memo.get(key)!
  let id: string | undefined
  if (a.pedalId && a.pedalId.startsWith(`${kind}:`)) id = a.pedalId
  if (!id && !(kind === 'cab' && SPEAKER_MAKERS.test(a.maker ?? ''))) id = best(await amps(), kind, a)
  if (!id && kind === 'cab') id = CAB_BY_SIZE.find(([re]) => re.test(a.name.toLowerCase()))?.[1] ?? CAB_DEFAULT
  const out = id ?? null
  if (out) await ensureGear([out]).catch(() => undefined)
  memo.set(key, out && PEDAL_BY_ID.has(out) ? out : null)
  return memo.get(key)!
}

export function useGearStamp() {
  return useSyncExternalStore(onGear, gearStamp)
}

/** For a file-based amp or cab block: a catalog photo of the same (or a close) unit, if there is one. */
export function useStandIn(b: BlockState, asset?: AssetRef): string | null {
  const def = getModel(b.model)
  const kind = def?.category === 'amp' ? 'amp' : def?.category === 'cab' ? 'cab' : null
  const need = Boolean(kind && !def?.pedal)
  const key = need && asset ? `${kind}|${asset.id}` : need && kind === 'cab' ? 'cab|-' : ''
  const [id, setId] = useState<string | null>(() => (key ? (memo.get(key) ?? null) : null))
  useEffect(() => {
    if (!key || !kind) {
      setId(null)
      return
    }
    let live = true
    if (!asset) {
      if (kind === 'cab') void ensureGear([CAB_DEFAULT]).then(() => live && setId(PEDAL_BY_ID.has(CAB_DEFAULT) ? CAB_DEFAULT : null))
      else setId(null)
    } else void resolve(kind, asset).then((x) => live && setId(x))
    return () => {
      live = false
    }
  }, [key, kind, asset])
  return id
}

const ROLES: [string, RegExp[]][] = [
  ['gain', [/gain|pre-?amp|drive/, /^(normal_)?vol(ume)?(_1)?$/]],
  ['bass', [/^bass/]],
  ['mid', [/^mid/]],
  ['treble', [/^treble/]],
  ['presence', [/presence/]],
  ['master', [/master/, /^vol(ume)?_?\d?$/]],
]

/** Wire a catalog photo's knobs to a file-based amp's own GAIN/BASS/MID/TREBLE/PRESENCE/MASTER. */
export function standInModel(photoId: string, b: BlockState, own: ModelDef) {
  const cat = getModel(PEDAL_PREFIX + photoId)
  if (!cat?.pedal) return null
  const used = new Set<string>()
  const map = new Map<string, ParamDef>()
  for (const [role, res] of ROLES) {
    const mine = own.params.find((x) => x.id === role)
    if (!mine) continue
    for (const re of res) {
      const hit = cat.params.find((x) => !used.has(x.id) && (x.kind ?? 'knob') === 'knob' && (re.test(x.id) || re.test(x.label.toLowerCase())))
      if (hit) {
        used.add(hit.id)
        map.set(hit.id, mine)
        break
      }
    }
  }
  const scale = (from: ParamDef, to: ParamDef, v: number) => to.min + ((v - from.min) / (from.max - from.min || 1)) * (to.max - to.min)
  const params = cat.params.filter((x) => map.has(x.id))
  const def: ModelDef = { ...cat, params }
  const view: BlockState = { ...b, params: Object.fromEntries(params.map((x) => [x.id, scale(map.get(x.id)!, x, b.params[map.get(x.id)!.id] ?? map.get(x.id)!.default)])) }
  const back = (id: string, v: number) => {
    const mine = map.get(id)
    const x = params.find((q) => q.id === id)
    return mine && x ? ([mine.id, scale(x, mine, v)] as const) : null
  }
  return { def, view, back }
}
