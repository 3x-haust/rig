import { makeBlock, normalizePreset } from './ops'
import type { Block, Preset } from './types'
import levels from './worship-levels.json'

export const WORSHIP = [
  { name: 'GLASS CLEAN', eq: [-2.5, -0.8, -1.2, 0.5, 0.9, -0.4, -1.6], bpm: 68, beat: 1, start: 0, drive: 1.5, wet: 2.1, feedback: 2.7, room: 2.0, air: 4.2, cut: 6500 },
  { name: 'PRISM D8', eq: [-3, -1.4, -1, 0.2, 1, 0.7, -1.2], bpm: 76, beat: 0.75, start: 1, drive: 1.9, wet: 4.4, feedback: 3.2, room: 1.6, air: 3.8, cut: 7800 },
  { name: 'SPARK RHY', eq: [-3.5, -1.5, -0.7, 0.8, 1.1, -0.3, -1.6], bpm: 132, beat: 0.75, start: 2, drive: 2.6, wet: 2.4, feedback: 2.1, room: 1.2, air: 3.5, cut: 7500 },
  { name: 'EMBER OD', eq: [-3, -1.4, -1.2, 0.9, 0.7, -0.7, -2], bpm: 84, beat: 0.75, start: 3, drive: 3.1, wet: 2.8, feedback: 2.8, room: 1.8, air: 4.1, cut: 6900 },
  { name: 'HALO LEAD', eq: [-2.5, -1.2, -0.6, 1.1, 0.6, -1, -2.5], bpm: 72, beat: 1, start: 4, drive: 3.7, wet: 2.9, feedback: 3.0, room: 1.9, air: 3.6, cut: 6400 },
  { name: 'CLOUD SWELL', eq: [-3.5, -1.8, -0.8, 0.4, 0.3, -1.3, -2.5], bpm: 60, beat: 1, start: 5, drive: 1.6, wet: 3.5, feedback: 4.3, room: 2.4, air: 5.3, cut: 5800 },
]
export const worshipGear = ['boss-bd2', 'amp:fender-65-deluxe-reverb', 'cab:two-rock-212', 'boss-ge7', 'boss-ce2w', 'boss-dd8', 'boss-rv6', 'strymon-bigsky']
export const parts = ['클린', '아르페', '리듬', '후렴', '리드', '기도']

// DD-8 mode 2 in pedal/map.rs uses the full logarithmic 1..2500 ms range.
export function syncedDelay(b: Block, bpm: number): Block {
  if (b.gear !== 'boss-dd8' || !b.beat || b.values.mode !== 2) return b
  const time = 10 * Math.log(60000 * b.beat / bpm) / Math.log(2500)
  return { ...b, values: { ...b.values, time } }
}

export function worshipPreset(r: typeof WORSHIP[number], i: number): Preset {
  const id = 'worship-' + i
  const pedal = (gear: string, v: Record<string, number>) => ({
    ...makeBlock(gear, v, true, { type: 'circuit' }), id: id + '-' + gear,
  })
  const drive = pedal('boss-bd2', { gain: r.drive, tone: 4.1, level: levels.drive[i] })
  const boost = pedal('boss-ge7', { band_100: -2, band_400: -1, band_800: 1, band_1600: 1.5, band_6400: -1, level: levels.boost[i] })
  const chorus = pedal('boss-ce2w', { rate: 2, depth: 2.6 })
  const delay = syncedDelay({ ...pedal('boss-dd8', { mode: 2, level: r.wet, feedback: r.feedback }), beat: r.beat }, r.bpm)
  const room = pedal('boss-rv6', { mode: i === 2 ? 3 : 5, level: r.room, time: i === 2 ? 1.8 : 3.1, tone: 4.4 })
  const cloud = pedal('strymon-bigsky', { type: 6, decay: 7.6, mix: r.air, predelay: 2.2, tone: 3.6, mod: 3.2 })
  const [lo, lowMid, box, mid, bite, air, top] = r.eq
  const eq = { ...pedal('boss-ge7', { band_100: lo, band_200: lowMid, band_400: box, band_800: mid,
    band_1600: bite, band_3200: air, band_6400: top, level: 0 }), id: id + '-eq', caption: 'MAIN EQ' }
  const post = [{ ...boost, caption: 'LIFT' }, chorus, delay, room, cloud, eq]
  const scenes = [[room], [delay, room], [drive, room], [drive, delay, room],
    [drive, boost, delay, room], [chorus, delay, cloud]].map(active =>
    Object.fromEntries([drive, ...post].map(b => [b.id, b === eq || active.some(a => a.id === b.id)])))
  const enable = (b: Block) => ({ ...b, on: scenes[r.start][b.id] })
  return normalizePreset({
    id, name: r.name, tempo: r.bpm, volume: levels.volume[i], pre: [enable(drive)], post: post.map(enable),
    amp: { ...makeBlock(worshipGear[1], { bass: [4.5,4.1,3.9,4.1,4.3,4.0][i], treble: [4.9,5.3,5.2,4.9,4.6,4.5][i] }), id: id + '-amp' },
    cab: { ...makeBlock(worshipGear[2], { lowcut: i === 2 ? 115 : 95, highcut: r.cut, micX: 35, micCm: 6 }), id: id + '-cab' },
    scenes, scene: r.start, sceneNames: parts,
  })
}
