import type { CatalogPedal } from '../gear/catalog'
import type { ParamDef } from '../gear/types'
import { DUAL, MODELS, MULTI, RoleView, familyOf, pedalParams, roleOf, selectorsOf, shelvesOf, type Family } from './roles'

export type SpecParam = Omit<ParamDef, 'show'>

export interface PedalSpec {
  id: string
  name: string
  family: Family
  kind: string
  category: string
  voicing: CatalogPedal['dsp']['voicing'] | Record<string, unknown>
  params: SpecParam[]
  roles: Record<string, string>
  legacy: { model: string; roles: Record<string, string> } | null
  cal: number
  shelves: { bassHz: number; trebleHz: number }
  capture?: { path: string; conditioning: string[] }
  selectors: { id: string; groups: string[][]; buttons?: string[] }[]
}

/** Catalog pedals the native engine can render with a hand-tuned legacy model instead of the generic family. */
export const LEGACY_OF: Record<string, string> = {
  'ibanez-ts808': 'ibanez-ts808',
  'klon-centaur': 'klon-centaur',
  'boss-bd2': 'boss-bd2',
  'proco-rat-2': 'proco-rat2',
  'boss-ds1': 'boss-ds1',
  'ehx-big-muff-box': 'ehx-big-muff',
  'dunlop-ffm1': 'dunlop-fuzz-face',
  'xotic-ep': 'xotic-ep-booster',
  'darkglass-microtubes-b7k': 'darkglass-b7k',
  'mxr-m102': 'mxr-dyna-comp',
  'boss-ge7': 'boss-ge7',
  'boss-geb7': 'boss-geb7',
  'dunlop-gcb95': 'dunlop-crybaby',
  'boss-ce2w': 'boss-ce2',
  'mxr-m101': 'mxr-phase90',
  'boss-tr2': 'boss-tr2',
  'mxr-m117r': 'mxr-m117r',
  'boss-dd3': 'boss-dd3',
  'mxr-m169': 'mxr-carbon-copy',
}

const PASSIVE = /^(util|ramp|core_on|boost_on|stage2_on|amb_on|sat_on)$/

const bandHz = (label: string) => {
  const m = label.toLowerCase().match(/^([\d.]+)(k?)$/)
  return m ? Math.round(Number(m[1]) * (m[2] ? 1000 : 1)) : 0
}

function legacyRoles(fam: Family, legacy: ParamDef[], params: ParamDef[], roles: Record<string, string>) {
  const view = new RoleView(params, roles)
  const names = legacy.map((p) => p.id)
  const map = legacy.map((lp) => [lp.id, /^b\d$/.test(lp.id) ? `band:${bandHz(lp.label)}` : roleOf(fam, lp.id, names, lp.label, lp.kind === 'switch' ? 'switch' : 'knob')] as const)
  const mapped = new Set(map.map(([, r]) => r).filter((r) => view.has(r)))
  return view.roles().every((r) => PASSIVE.test(r) || mapped.has(r)) ? Object.fromEntries(map) : null
}

/**
 * What the native engine needs to build a pedal: its controls, their roles and its voicing.
 * `legacyParams` gives the controls of a legacy model by id; without it the generic family is used.
 */
export function pedalSpec(p: CatalogPedal, legacyParams?: (model: string) => ParamDef[] | undefined): PedalSpec {
  const family = familyOf(p)
  const { params, roles } = pedalParams(p)
  const model = LEGACY_OF[p.id]
  const lparams = model ? legacyParams?.(model) : undefined
  const lroles = model && lparams ? legacyRoles(family, lparams, params, roles) : null
  return {
    id: p.id,
    name: p.name,
    family,
    kind: p.kind ?? 'pedal',
    category: p.category,
    voicing: MODELS[p.id] ? { ...p.dsp.voicing, model: MODELS[p.id].model } : MULTI[p.id] ? { ...p.dsp.voicing, selector: MULTI[p.id].selector } : DUAL[p.id] ? { ...p.dsp.voicing, dual: DUAL[p.id] } : p.dsp.voicing,
    params: params.map(({ show: _show, ...d }) => d),
    roles,
    legacy: lroles && model ? { model, roles: lroles } : null,
    cal: p.cal ?? 0,
    shelves: shelvesOf(p),
    selectors: selectorsOf(p, params, roles),
  }
}
