import { MODEL_BY_ID, defaultParams } from '../audio/models'
import type { BlockState, Patch } from '../audio/rig'

export const uid = () => Math.random().toString(36).slice(2, 10)

export function block(model: string, on = true, params: Record<string, number> = {}, asset?: string): BlockState {
  const def = MODEL_BY_ID.get(model)
  if (!def) throw new Error(model)
  return {
    uid: uid(),
    model,
    on,
    params: { ...defaultParams(def), ...params },
    asset: asset ?? def.defaultAsset ?? undefined,
  }
}

const amp = (asset: string, params: Record<string, number> = {}) => block('nam-amp', true, params, asset)
const cab = (asset: string, params: Record<string, number> = {}) => block('ir-cab', true, params, asset)

export function factoryPatches(): Patch[] {
  return [
    {
      id: uid(),
      name: 'TEXAS BLUES',
      pre: [
        block('mxr-dyna-comp', false, { sens: 4, output: 5 }),
        block('ibanez-ts808', true, { drive: 3.5, tone: 5.5, level: 6.5 }),
        block('dunlop-crybaby', false),
      ],
      amp: amp('builtin:nam:deluxe', { bass: 5, mid: 6, treble: 5.5 }),
      cab: cab('builtin:ir:celestion'),
      loop: [block('fender-spring', true, { mix: 2.6, decay: 7 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'BRIT CRUNCH',
      pre: [block('klon-centaur', true, { gain: 3, treble: 5.5, output: 6.5 }), block('mxr-phase90', false)],
      amp: amp('builtin:nam:jcm'),
      cab: cab('builtin:ir:celestion'),
      loop: [block('boss-dd3', false, { level: 3, feedback: 3, time: 360 }), block('emt-140', true, { mix: 1.8 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'MODERN HIGH GAIN',
      pre: [
        block('isp-decimator', true, { thr: 4.5 }),
        block('ibanez-ts808', true, { drive: 0, tone: 6, level: 8 }),
        block('boss-ge7', false, { b2: 4, b4: 3 }),
      ],
      amp: amp('builtin:nam:5153', { bass: 5.5, mid: 5, treble: 5.5 }),
      cab: cab('builtin:ir:mesa', { lowcut: 85, highcut: 8000 }),
      loop: [block('boss-dd3', false, { level: 2.5, feedback: 2, time: 420 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'JAZZ CHORUS CLEAN',
      pre: [block('mxr-dyna-comp', true, { sens: 3.5, output: 5 }), block('boss-ce2', true, { rate: 2.5, depth: 6 })],
      amp: amp('builtin:nam:jc'),
      cab: cab('builtin:ir:eminence'),
      loop: [block('emt-140', true, { mix: 2.8, decay: 6 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'FUZZ & SPRING',
      pre: [block('dunlop-fuzz-face', true, { fuzz: 7.5, volume: 5 }), block('boss-tr2', false)],
      amp: amp('builtin:nam:ac10'),
      cab: cab('builtin:ir:celestion'),
      loop: [block('fender-spring', true, { mix: 3.5 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'DUMBLE LEAD',
      pre: [block('xotic-ep-booster', true, { boost: 4 }), block('boss-bd2', false)],
      amp: amp('builtin:nam:dumble'),
      cab: cab('builtin:ir:celestion'),
      loop: [block('mxr-carbon-copy', true, { regen: 3.5, mix: 3.5, time: 380 }), block('emt-140', true, { mix: 2.5 })],
      volume: 0,
    },
    {
      id: uid(),
      name: 'RAT & MUFF',
      pre: [block('proco-rat2', true, { dist: 5.5, filter: 3.5 }), block('ehx-big-muff', false), block('mxr-m117r', false)],
      amp: amp('builtin:nam:jcm', { gain: 3.5 }),
      cab: cab('builtin:ir:mesa'),
      loop: [block('boss-dd3', false)],
      volume: 0,
    },
    {
      id: uid(),
      name: 'BASS · DARKGLASS',
      pre: [
        block('mxr-dyna-comp', true, { sens: 3, output: 5 }),
        block('darkglass-b7k', true, { blend: 4.5, drive: 5 }),
        block('boss-geb7', false),
      ],
      amp: amp('builtin:nam:ampeg'),
      cab: cab('builtin:ir:ampeg', { lowcut: 35, highcut: 7000 }),
      loop: [],
      volume: 0,
    },
  ]
}
