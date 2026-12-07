import { getModel, defaultParams, MODEL_BY_ID } from '../audio/models'
import { PHOTO_OF_LEGACY, PEDAL_PREFIX } from '../audio/pedal'
import { familyOf, roleOf } from '../audio/families'
import type { BlockState, Patch } from '../audio/rig'

export const uid = () => Math.random().toString(36).slice(2, 10)

export function block(model: string, on = true, params: Record<string, number> = {}, asset?: string | null): BlockState {
  const def = getModel(model)
  if (!def) throw new Error(model)
  return {
    uid: uid(),
    model,
    on,
    params: { ...defaultParams(def), ...params },
    asset: asset === null ? undefined : (asset ?? def.defaultAsset ?? undefined),
  }
}

const P = (id: string, on = true, params: Record<string, number> = {}, asset?: string | null) => block(PEDAL_PREFIX + id, on, params, asset)
const DSP = null

const amp = (asset: string, params: Record<string, number> = {}) => block('nam-amp', true, params, asset)
const cab = (asset: string, params: Record<string, number> = {}) => block('ir-cab', true, params, asset)

export function factoryPatches(): Patch[] {
  return [
    {
      id: uid(),
      name: 'TEXAS BLUES',
      pre: [P('xotic-sp', false), P('ibanez-ts9', true, { drive: 4, tone: 5.5, level: 6 }), P('dunlop-gcb95', false)],
      amp: amp('builtin:nam:deluxe', { bass: 5, mid: 6, treble: 5.5 }),
      cab: cab('builtin:ir:celestion'),
      loop: [P('fender-marine-layer', true, { mix: 3, decay: 5 })],
      volume: -3,
    },
    {
      id: uid(),
      name: 'BRIT CRUNCH',
      pre: [P('klon-centaur', true, { gain: 4, treble: 5.5, level: 5.5 }), P('mxr-m101', false)],
      amp: amp('builtin:nam:jcm'),
      cab: cab('builtin:ir:celestion'),
      loop: [P('boss-dd3', false, { level: 3, feedback: 3, time: 5, mode: 2 }), P('ehx-holy-grail-nano', true, { mode: 1, reverb: 3 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'MODERN HIGH GAIN',
      pre: [P('boss-ns2', true, { threshold: 4.5 }), P('ibanez-ts808', true, { drive: 0, tone: 6, level: 8 }, DSP), P('boss-ge7', false, { band_400: 4, band_1600: 3 })],
      amp: amp('builtin:nam:5153', { bass: 5.5, mid: 5, treble: 5.5 }),
      cab: cab('builtin:ir:mesa', { lowcut: 85, highcut: 8000 }),
      loop: [P('boss-dd3', false, { level: 2.5, feedback: 2, time: 5.5, mode: 2 })],
      volume: 1.5,
    },
    {
      id: uid(),
      name: 'JAZZ CHORUS CLEAN',
      pre: [P('mxr-m102', true, { sustain: 3.5, level: 5 }), P('boss-ce2w', true, { rate: 2.5, depth: 6 })],
      amp: amp('builtin:nam:jc'),
      cab: cab('builtin:ir:eminence'),
      loop: [P('boss-rv6', true, { level: 3, time: 5, tone: 5, mode: 4 })],
      volume: 10,
    },
    {
      id: uid(),
      name: 'FUZZ & SPRING',
      pre: [P('dunlop-ffm1', true, { fuzz: 7.5, volume: 5 }), P('boss-tr2', false)],
      amp: amp('builtin:nam:ac10'),
      cab: cab('builtin:ir:celestion'),
      loop: [P('fender-marine-layer', true, { mix: 4 })],
      volume: -8,
    },
    {
      id: uid(),
      name: 'DUMBLE LEAD',
      pre: [P('xotic-ep', true), P('boss-bd2', false)],
      amp: amp('builtin:nam:dumble'),
      cab: cab('builtin:ir:celestion'),
      loop: [P('mxr-m169', true, { feedback: 3.5, mix: 3.5, time: 5 }), P('ehx-holy-grail-nano', true, { mode: 1, reverb: 2.5 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'RAT & MUFF',
      pre: [P('proco-rat-2', true, { gain: 5.5, filter: 3.5 }), P('ehx-big-muff-box', false), P('mxr-m117r', false)],
      amp: amp('builtin:nam:jcm', { gain: 3.5 }),
      cab: cab('builtin:ir:mesa'),
      loop: [P('boss-dd3', false, { mode: 2 })],
      volume: 2.5,
    },
    {
      id: uid(),
      name: 'ORANGE CRUNCH',
      pre: [P('ibanez-tube-screamer-mini', false), P('mxr-m169', false, { mix: 3 })],
      amp: amp('lib:aidax-orange-rockerverb-50-crunchy1'),
      cab: cab('builtin:ir:celestion'),
      loop: [P('strymon-bigsky', true, { mix: 3, decay: 5, type: 1 })],
      volume: 1,
    },
    {
      id: uid(),
      name: 'FRIEDMAN + DS-1',
      pre: [P('boss-ns2', true, { threshold: 4 }), P('boss-ds1', true, { gain: 4, tone: 5, level: 5 })],
      amp: amp('lib:proteus-tonelibrary-friedmansmallbox-gainknob', { m0: 5 }),
      cab: cab('builtin:ir:mesa', { lowcut: 80, highcut: 8500 }),
      loop: [P('boss-dd3', false, { mode: 2 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'SWEDE HM-2',
      pre: [P('boss-ns2', true, { threshold: 5 }), P('boss-hm2w', true)],
      amp: amp('builtin:nam:jcm', { gain: 4 }),
      cab: cab('builtin:ir:mesa', { lowcut: 90 }),
      loop: [],
      volume: 2,
    },
    {
      id: uid(),
      name: 'BASS · DARKGLASS',
      instrument: 'bass',
      pre: [P('mxr-m102', true, { sustain: 3, level: 5 }), P('darkglass-microtubes-b7k', true, { blend: 4.5, drive: 5 }), P('boss-geb7', false)],
      amp: amp('builtin:nam:ampeg'),
      cab: cab('builtin:ir:ampeg', { lowcut: 35, highcut: 7000 }),
      loop: [],
      volume: 9,
    },    {
      id: uid(),
      name: 'BASS · SVT CLEAN',
      instrument: 'bass',
      pre: [P('origin-cali76-bass', true), P('mxr-m82', false)],
      amp: amp('builtin:nam:ampeg', { gain: 3.5 }),
      cab: cab('builtin:ir:ampeg', { lowcut: 35, highcut: 6500 }),
      loop: [],
      volume: 9,
    },
    {
      id: uid(),
      name: 'BASS · SANSAMP',
      instrument: 'bass',
      pre: [P('mxr-m87', true), P('tech21-sansamp-bass-driver', true), P('mxr-m288', false)],
      amp: amp('builtin:nam:ampeg', { gain: 3 }),
      cab: cab('builtin:ir:ampeg', { lowcut: 35, highcut: 7000 }),
      loop: [],
      volume: 6,
    },
  ]
}

export function initPatch(instrument: 'guitar' | 'bass'): Patch {
  return instrument === 'bass'
    ? { id: uid(), name: 'NEW BASS', instrument, pre: [], amp: amp('builtin:nam:ampeg'), cab: cab('builtin:ir:ampeg', { lowcut: 35, highcut: 7000 }), loop: [], volume: 6 }
    : { id: uid(), name: 'NEW PATCH', instrument, pre: [], amp: amp('builtin:nam:deluxe'), cab: cab('builtin:ir:celestion'), loop: [], volume: 0 }
}

function migrateBlock(b: BlockState): BlockState {
  const photo = PHOTO_OF_LEGACY[b.model]
  const legacy = MODEL_BY_ID.get(b.model)
  const next = photo ? getModel(PEDAL_PREFIX + photo) : undefined
  if (!photo || !legacy || !next?.pedal) return b
  const fam = familyOf(next.pedal)
  const lnames = legacy.params.map((p) => p.id)
  const nnames = next.params.map((p) => p.id)
  const lroles = new Map(
    legacy.params.map((lp) => {
      const band = /^b\d$/.test(lp.id) ? lp.label.toLowerCase().match(/^([\d.]+)(k?)$/) : null
      const role = band ? `band:${Math.round(Number(band[1]) * (band[2] ? 1000 : 1))}` : roleOf(fam, lp.id, lnames)
      return [role, lp]
    }),
  )
  const params: Record<string, number> = { ...defaultParams(next) }
  for (const np of next.params) {
    const lp = lroles.get(roleOf(fam, np.id, nnames))
    const v = lp ? b.params[lp.id] : undefined
    if (lp && v !== undefined) {
      if (np.unit === 'dB' && lp.unit === 'dB') params[np.id] = Math.min(np.max, Math.max(np.min, v))
      else params[np.id] = np.min + ((v - lp.min) / (lp.max - lp.min || 1)) * (np.max - np.min)
    }
  }
  return { uid: b.uid, model: next.id, on: b.on, params }
}

export function migratePatch(p: Patch): Patch {
  return { ...p, pre: p.pre.map(migrateBlock), loop: p.loop.map(migrateBlock) }
}
