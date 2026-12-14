import { makeBlock, normalizePreset } from './ops'
import type { Block, Preset } from './types'
import levels from './worship-bass-levels.json'
import { WORSHIP } from './worship'

export const BASS_WORSHIP = [
  { name: 'VELVET LOW', eq: [-1.5, 0.8, -1.5, -0.7, 0.6, -1.4, -3], cutoff: 3600, low: 34, drive: 1.7, blend: 1.8, mid: 4.9, attack: 3.4 },
  { name: 'SILK POCKET', eq: [-1, 0.4, -1.8, -0.5, 1.2, 0.5, -2], cutoff: 4600, low: 36, drive: 2.1, blend: 2.2, mid: 5.2, attack: 4.2 },
  { name: 'PULSE 8', eq: [-1.8, 0, -1.2, 0.4, 1.4, 1, -1.5], cutoff: 5900, low: 42, drive: 2.8, blend: 2.4, mid: 5.5, attack: 5.4 },
  { name: 'AMBER GRIT', eq: [-1.5, 0.6, -1.5, -0.6, 1, -0.8, -2.5], cutoff: 5300, low: 38, drive: 3.2, blend: 3.1, mid: 5.1, attack: 4.6 },
  { name: 'NOVA FILL', eq: [-1.2, 0, -1.4, 0.3, 1.6, 0.5, -1.5], cutoff: 6200, low: 38, drive: 2.6, blend: 2.5, mid: 5.4, attack: 4.8 },
  { name: 'TIDAL AIR', eq: [-1.5, 0.5, -1.3, -0.7, 0.3, -1.8, -3], cutoff: 3900, low: 33, drive: 1.5, blend: 1.7, mid: 4.8, attack: 3.2 },
]
export const bassGear = ['mxr-m87','darkglass-microtubes-b7k','boss-geb7','boss-ceb3','amp:ampeg-svt-cl','cab:ampeg-svt-810e']
export const bassParts = ['전주', '벌스', '리듬', '후렴', '필인', '기도']

export function bassWorshipPreset(r: typeof BASS_WORSHIP[number], i: number): Preset {
  const id = 'bass-worship-' + i
  const pedal = (gear: string, v: Record<string, number>, suffix = gear): Block => ({
    ...makeBlock(gear, v, true, { type: 'circuit' }), id: id + '-' + suffix,
  })
  const comp = pedal('mxr-m87', { input: 4.2, ratio: 0, attack: r.attack, release: i === 2 ? 3 : 4.5, output: 5 })
  const grit = pedal('darkglass-microtubes-b7k', { drive: r.drive, blend: r.blend, level: 6.8, bass: 5, low_mid: 4.7, high_mid: 5.3, treble: 4.3 })
  const soft = pedal('boss-geb7', { band_50: -0.5, band_120: 0.6, band_400: -1.2, band_800: -1, band_4500: -3, band_10000: -4, level: levels.soft[i] }, 'warm')
  const punch = pedal('boss-geb7', { band_50: -1.3, band_120: 0.5, band_400: -1, band_800: 2, band_4500: 1, level: levels.boost[i] }, 'attack')
  const body = pedal('boss-geb7', { band_50: -0.4, band_120: 0.6, band_400: 0.6, band_800: 0.7, band_4500: -0.6, level: levels.body[i] }, 'body')
  const chorus = pedal('boss-ceb3', { rate: 1.7, depth: 2.1 })
  const [lo, punchHz, box, mids, edge, attack, top] = r.eq
  const eq = { ...pedal('boss-geb7', { band_50: lo, band_120: punchHz, band_400: box, band_500: mids,
    band_800: edge, band_4500: attack, band_10000: top, level: 0 }, 'eq'), caption: 'MAIN EQ' }
  soft.caption = 'WARM'
  punch.caption = 'PUNCH'
  body.caption = 'BODY'
  const all = [comp, grit, soft, punch, body, chorus, eq]
  const scenes = [[comp, soft], [comp], [comp, punch], [comp, body], [comp, body, punch], [comp, soft, chorus]].map(active =>
    Object.fromEntries(all.map(b => [b.id, b === grit ? i === 3 || i === 4 : b === eq || active.includes(b)])))
  const enable = (b: Block) => ({ ...b, on: scenes[i][b.id] })
  return normalizePreset({
    id, name: r.name, instrument: 'bass', tempo: WORSHIP[i].bpm, volume: levels.volume[i],
    pre: [comp, grit].map(enable), post: [soft, punch, body, chorus, eq].map(enable),
    amp: { ...makeBlock('amp:ampeg-svt-cl', { gain: 4.3, bass: 4.8, mid: r.mid, treble: 4.4 }), id: id + '-amp' },
    cab: { ...makeBlock('cab:ampeg-svt-810e', { lowcut: r.low, highcut: r.cutoff, micX: 32, micCm: 5 }), id: id + '-cab' },
    scenes, scene: i, sceneNames: bassParts,
    stompNames: ['컴프', '드라이브', '온기', '어택', '두께', '코러스'],
  })
}
