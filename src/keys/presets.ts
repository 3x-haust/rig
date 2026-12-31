import { makeLayer, normalizePreset } from '../model/ops'
import type { KeyKind, Layer, Preset } from '../model/types'

type Values = Record<string, number>
type LayerRecipe = [KeyKind, Values, Partial<Omit<Layer, 'id' | 'kind' | 'values'>>?]
interface Recipe {
  name: string
  text: string
  layers: LayerRecipe[]
  volume?: number
}

const bars = (s: string): Values => Object.fromEntries([...s].map((c, i) => [`bar${i}`, Number(c)]))

const PAD: Values = { wave1: 0, wave2: 0, fine2: 1.6, mix: 5, unison: 5, spread: 5.5, sub: 2, cutoff: 5.2, reso: 1.2, fenv: 1.5, fattack: 7, fdecay: 8, fsustain: 6, attack: 7, decay: 8, sustain: 8.5, release: 8.4, lfo: 3.4, wah: 0.6, chorus: 6, touch: 2 }
const STRINGS: Values = { wave1: 0, wave2: 0, pitch2: 12, fine2: 1.2, mix: 3.4, unison: 7, spread: 4.6, cutoff: 6.5, reso: 0.6, fenv: 1, fattack: 5.6, fdecay: 7, fsustain: 7, attack: 5.4, decay: 7, sustain: 9, release: 6.7, lfo: 7.9, vibrato: 1.6, chorus: 7, touch: 4 }
const BASS: Values = { reverb: 0, wave1: 0, wave2: 1, fine2: 0.6, mix: 4.5, sub: 6, cutoff: 4, reso: 3, fenv: 4, fattack: 0, fdecay: 5.6, fsustain: 2, attack: 0.6, decay: 6.8, sustain: 7, release: 3.6, mode: 1, chorus: 0, touch: 4 }

export const KEYS: Recipe[] = [
  { name: 'GRAND PIANO', text: '스튜디오 그랜드 피아노', layers: [['piano', { reverb: 2.5, size: 4.5 }]] },
  { name: 'PIANO & PAD', text: '피아노 뒤에 깔리는 패드', layers: [['piano', { tone: 4.4, reverb: 3, size: 5.5 }], ['synth', { ...PAD, reverb: 5, size: 7 }, { level: -11 }]] },
  { name: 'STAGE EP', text: '따뜻한 일렉트릭 피아노', layers: [['epiano', { body: 0, bell: 5, bark: 4.5, trem: 3.5, rate: 4.4, tone: 4.6, chorus: 4, reverb: 2.5 }]] },
  { name: 'REED EP', text: '거친 리드 피아노', layers: [['epiano', { body: 1, bell: 5, bark: 6.4, trem: 4.5, rate: 5.8, tone: 5.6, reverb: 1.8, size: 3 }]] },
  { name: 'GOSPEL ORGAN', text: '느린 로터리 오르간', layers: [['organ', { ...bars('888000008'), chorus: 5, click: 4, drive: 2.5, rotary: 1, reverb: 2.6 }]] },
  { name: 'WARM PAD', text: '천천히 차오르는 패드', layers: [['synth', { ...PAD, reverb: 5.5, size: 7.5 }]] },
  { name: 'JAZZ ORGAN', text: '퍼커션이 튀는 재즈 오르간', layers: [['organ', { ...bars('888000000'), perc: 2, slow: 0, chorus: 6, click: 6, drive: 2, rotary: 0, reverb: 1.6, size: 3 }]] },
  { name: 'ROCK ORGAN', text: '찌그러진 록 오르간', layers: [['organ', { ...bars('888600000'), perc: 0, chorus: 0, click: 6, drive: 7, rotary: 2, reverb: 1.6, size: 3 }]] },
  { name: 'STRINGS', text: '넓은 현악', layers: [['synth', { ...STRINGS, reverb: 4.5, size: 6 }]] },
  { name: 'BRASS', text: '두꺼운 신스 브라스', layers: [['synth', { wave1: 0, wave2: 0, fine2: 1.8, mix: 5, unison: 3, spread: 3.4, cutoff: 4.2, reso: 1.4, fenv: 5, fattack: 4.2, fdecay: 6.6, fsustain: 5.5, attack: 3.6, decay: 7, sustain: 8.5, release: 5.2, chorus: 4, touch: 6, reverb: 3 }]] },
  { name: 'PLUCK', text: '짧게 튕기는 신스', layers: [['synth', { wave1: 0, wave2: 1, pitch2: 12, mix: 3.6, unison: 3, spread: 4, cutoff: 3.2, reso: 3.6, fenv: 6, fattack: 0, fdecay: 5.4, fsustain: 0.5, attack: 0, decay: 6.2, sustain: 0, release: 5.8, chorus: 4, touch: 6, delay: 4, feedback: 4, reverb: 3.5, size: 6 }, { level: 5 }]] },
  { name: 'BELL', text: '맑은 FM 벨', layers: [['synth', { wave1: 3, wave2: 3, pitch2: 19, fine2: 0.4, mix: 1.4, fm: 5.2, cutoff: 9.4, reso: 0, fenv: 0, attack: 0, decay: 8.4, sustain: 0, release: 7.8, chorus: 3.5, touch: 7, reverb: 4.5, size: 7 }]] },
  { name: 'SUPER SAW', text: '여러 겹 톱니파', layers: [['synth', { wave1: 0, wave2: 0, pitch2: 12, fine2: 1.4, mix: 3.2, unison: 7, spread: 6.6, sub: 2, cutoff: 8, reso: 1, fenv: 1.6, fdecay: 6, fsustain: 5, attack: 1.4, decay: 7, sustain: 9, release: 5.8, chorus: 3, touch: 2, reverb: 3.8 }]] },
  { name: 'MONO LEAD', text: '미끄러지는 솔로 리드', layers: [['synth', { wave1: 0, wave2: 1, fine2: 1.2, mix: 4.4, sub: 2, cutoff: 6, reso: 3.4, fenv: 3, fattack: 1, fdecay: 6.4, fsustain: 5, attack: 1, decay: 6, sustain: 9, release: 4.6, lfo: 8, vibrato: 1.4, glide: 4, mode: 2, chorus: 1.5, touch: 2, delay: 3.6, feedback: 3.6, reverb: 2.6 }, { level: 5 }]] },
  { name: 'SYNTH BASS', text: '굵은 모노 베이스', layers: [['synth', BASS, { level: 5 }]] },
  { name: 'BASS | PIANO', text: '왼손 베이스 오른손 피아노', layers: [['synth', BASS, { hi: 54, sustain: false }], ['piano', { reverb: 2.5, size: 4.5 }, { lo: 55 }]] },
  { name: 'PAD | EP', text: '왼손 패드 오른손 일렉트릭 피아노', layers: [['synth', { ...PAD, reverb: 4.5, size: 7 }, { hi: 59, level: -5 }], ['epiano', { bell: 5.6, trem: 3, chorus: 3.5, reverb: 3, size: 6 }, { lo: 60 }]] },
  { name: 'PIANO STRINGS', text: '피아노와 현악 겹치기', layers: [['piano', { reverb: 3 }], ['synth', { ...STRINGS, reverb: 4.5, size: 6 }, { level: -9 }]] },
]

export function keysPreset(r: Recipe, i: number): Preset {
  const id = `keys-${i}`
  return normalizePreset({
    id,
    name: r.name,
    instrument: 'keys',
    volume: r.volume ?? 0,
    layers: r.layers.map(([kind, values, rest], n) => ({ ...makeLayer(kind, values), ...rest, id: `${id}-layer-${n}` })),
  })
}
