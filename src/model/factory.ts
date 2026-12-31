import { BASS_WORSHIP, bassGear, bassWorshipPreset } from './worshipBass'
import { WORSHIP, worshipGear, worshipPreset } from './worship'
import { KEYS, keysPreset } from '../keys/presets'
import { ensureGear } from '../gear/catalog'
import { makeBlock, normalizePreset } from './ops'
import { FACTORY_OFFSET, type Block, type Preset } from './types'

type Spec = [string, Record<string, number>?, boolean?]

interface Recipe {
  name: string
  instrument?: 'guitar' | 'bass'
  pre: Spec[]
  amp: Spec
  cab: Spec
  post: Spec[]
  volume: number
}

const LEGACY: Recipe[] = [
  {
    name: 'TEXAS BLUES',
    pre: [['xotic-sp', {}, false], ['ibanez-ts9', { drive: 4, tone: 5.5, level: 6 }], ['dunlop-gcb95', {}, false]],
    amp: ['amp:fender-65-deluxe-reverb'],
    cab: ['cab:fender-tone-master-fr-12'],
    post: [['boss-dd3', { level: 3, feedback: 3, time: 5 }], ['fender-marine-layer', { mix: 3, decay: 5 }]],
    volume: -3,
  },
  {
    name: 'BRIT CRUNCH',
    pre: [['klon-centaur', { gain: 4, treble: 5.5, level: 5.5 }], ['mxr-m101', {}, false]],
    amp: ['amp:marshall-jcm800-2203', { x_gate: 5 }],
    cab: ['cab:marshall-1960a'],
    post: [['boss-dd3', { level: 3, feedback: 3, time: 5, mode: 2 }, false], ['ehx-holy-grail-nano', { mode: 1, reverb: 3 }]],
    volume: 0,
  },
  {
    name: 'MODERN HIGH GAIN',
    pre: [['boss-ns2', { threshold: 4.5 }], ['ibanez-ts808', { drive: 0, tone: 6, level: 8 }], ['boss-ge7', { band_400: 4, band_1600: 3 }, false]],
    amp: ['amp:peavey-6505-1992-original'],
    cab: ['cab:peavey-6505-412-slant', { lowcut: 85, highcut: 8000 }],
    post: [['boss-dd3', { level: 2.5, feedback: 2, time: 5.5, mode: 2 }, false]],
    volume: 1.5,
  },
  {
    name: 'JAZZ CHORUS CLEAN',
    pre: [['mxr-m102', { sustain: 3.5, level: 5 }], ['boss-ce2w', { rate: 2.5, depth: 6 }]],
    amp: ['amp:roland-jc-120'],
    cab: ['cab:two-rock-212'],
    post: [['boss-rv6', { level: 3, time: 5, tone: 5, mode: 4 }]],
    volume: 6,
  },
  {
    name: 'FUZZ & SPRING',
    pre: [['dunlop-ffm1', { fuzz: 7.5, volume: 5 }], ['boss-tr2', {}, false]],
    amp: ['amp:vox-ac15c1'],
    cab: ['cab:vox-v212c'],
    post: [['fender-marine-layer', { mix: 4 }]],
    volume: -6,
  },
  {
    name: 'DUMBLE LEAD',
    pre: [['xotic-ep'], ['boss-bd2', {}, false]],
    amp: ['amp:two-rock-classic-reverb-signature'],
    cab: ['cab:two-rock-212'],
    post: [['mxr-m169', { feedback: 3.5, mix: 3.5, time: 5 }], ['ehx-holy-grail-nano', { mode: 1, reverb: 2.5 }]],
    volume: 0,
  },
  {
    name: 'RAT & MUFF',
    pre: [['boss-ns2', { threshold: 4.5 }], ['proco-rat-2', { gain: 5.5, filter: 3.5 }], ['ehx-big-muff-box', {}, false], ['mxr-m117r', {}, false]],
    amp: ['amp:marshall-jcm800-2203', {}],
    cab: ['cab:marshall-1960a'],
    post: [['boss-dd3', { mode: 2 }, false]],
    volume: 2.5,
  },
  {
    name: 'ORANGE CRUNCH',
    pre: [['ibanez-tube-screamer-mini', {}, false], ['mxr-m169', { mix: 3 }, false]],
    amp: ['amp:orange-rockerverb-50-mkiii'],
    cab: ['cab:orange-ppc412'],
    post: [['strymon-bigsky', { mix: 3, decay: 5, type: 1 }]],
    volume: 1,
  },
  {
    name: 'FRIEDMAN + DS-1',
    pre: [['boss-ns2', { threshold: 4 }], ['boss-ds1', { gain: 4, tone: 5, level: 5 }]],
    amp: ['amp:friedman-be-100-deluxe'],
    cab: ['cab:friedman-412', { lowcut: 80, highcut: 8500 }],
    post: [['boss-dd3', { mode: 2 }, false]],
    volume: 0,
  },
  {
    name: 'SWEDE HM-2',
    pre: [['boss-ns2', { threshold: 5 }], ['boss-hm2w']],
    amp: ['amp:marshall-jcm800-2203'],
    cab: ['cab:marshall-1960a', { lowcut: 90 }],
    post: [],
    volume: 2,
  },
  {
    name: 'DARKGLASS',
    instrument: 'bass',
    pre: [['mxr-m102', { sustain: 3, level: 5 }], ['darkglass-microtubes-b7k', { blend: 4.5, drive: 5 }], ['boss-geb7', {}, false]],
    amp: ['amp:ampeg-svt-cl'],
    cab: ['cab:ampeg-svt-810e', { lowcut: 35, highcut: 7000 }],
    post: [],
    volume: 6,
  },
  {
    name: 'SVT CLEAN',
    instrument: 'bass',
    pre: [['origin-cali76-bass'], ['mxr-m82', {}, false]],
    amp: ['amp:ampeg-svt-vr'],
    cab: ['cab:ampeg-svt-810e', { lowcut: 35, highcut: 6500 }],
    post: [],
    volume: 6,
  },
  {
    name: 'SANSAMP',
    instrument: 'bass',
    pre: [['mxr-m87'], ['tech21-sansamp-bass-driver'], ['mxr-m288', {}, false]],
    amp: ['amp:ampeg-svt-7-pro'],
    cab: ['cab:ampeg-svt-410hlf', { lowcut: 35, highcut: 7000 }],
    post: [],
    volume: 4,
  },
]

const make = ([gear, values = {}, on = true]: Spec): Block => makeBlock(gear, values, on)

export const FACTORY_GEAR = [...worshipGear, ...bassGear]
const legacyGear = LEGACY.flatMap((r) => [...r.pre, r.amp, r.cab, ...r.post].map((s) => s[0]))

let built: Preset[] | null = null
let legacy: Preset[] = []
export function factoryAt(i: number) {
  if (i < LEGACY.length) return legacy[i]
  return built?.[i < FACTORY_OFFSET ? i - LEGACY.length : i - FACTORY_OFFSET]
}

export async function factoryPresets(): Promise<Preset[]> {
  if (built) return built
  await ensureGear([...FACTORY_GEAR, ...legacyGear]).catch(() => undefined)
  legacy = LEGACY.map((r, i) => {
    let n = 0
    const fix = (b: Block): Block => ({ ...b, id: `f${i + 1}b${n++}` })
    return normalizePreset({
      id: `factory-${i + 1}`,
      name: r.name,
      instrument: r.instrument ?? 'guitar',
      pre: r.pre.map(make).map(fix),
      amp: fix(make(r.amp)),
      cab: fix(make(r.cab)),
      post: r.post.map(make).map(fix),
      volume: r.volume,
    })
  })
  built = [...WORSHIP.map(worshipPreset), ...BASS_WORSHIP.map(bassWorshipPreset), ...KEYS.map(keysPreset)]
  return built
}

export const factorySync = () => built ?? []
