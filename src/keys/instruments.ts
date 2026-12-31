import type { ParamDef } from '../gear/types'
import type { KeyKind, Layer } from '../model/types'

// Parameter order is the engine's: crates/rig-keys/src/{piano,epiano,organ,synth}.rs, then fx.rs.

export interface KeyParam extends ParamDef {
  group: string
}

export interface KeyInstrument {
  kind: KeyKind
  name: string
  params: KeyParam[]
}

const k = (group: string, id: string, label: string, def = 5, extra: Partial<ParamDef> = {}): KeyParam => ({ group, id, label, min: 0, max: 10, default: def, ...extra })
const pick = (group: string, id: string, label: string, options: string[], def = 0): KeyParam => ({ group, id, label, min: 0, max: options.length - 1, default: def, step: 1, options, kind: options.length < 4 ? 'switch' : 'knob' })
const time = (v: number) => {
  const s = 0.001 * 10 ** (v * 0.4)
  return s < 1 ? `${s < 0.01 ? (s * 1000).toFixed(1) : Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`
}
const env = (group: string, id: string, label: string, def: number) => k(group, id, label, def, { show: time })
const WAVES = ['톱니', '사각', '삼각', '사인']

const OSC = '오실레이터'
const FILTER = '필터'
const AMP = '음량 곡선'
const MOVE = '움직임'
export const EFFECTS = '효과'

const chorus = k(EFFECTS, 'chorus', '코러스', 0)
/** Every instrument has these. The organ and synth bring their own chorus. */
const effects = (reverb: number): KeyParam[] => [
  k(EFFECTS, 'reverb', '리버브', reverb),
  k(EFFECTS, 'size', '울림 길이', 5, { show: (v) => `${(0.5 * 18 ** (v / 10)).toFixed(1)} s` }),
  k(EFFECTS, 'delay', '딜레이', 0),
  k(EFFECTS, 'delayTime', '간격', 7, { show: (v) => `${Math.round(40 * 25 ** (v / 10))} ms` }),
  k(EFFECTS, 'feedback', '반복', 3),
]

export const INSTRUMENTS: KeyInstrument[] = [
  {
    kind: 'piano',
    name: '그랜드 피아노',
    params: [k('소리', 'tone', '톤'), k('소리', 'dynamics', '강약', 6), k('소리', 'release', '여운'), k('소리', 'width', '넓이', 7), ...effects(2.5), chorus],
  },
  {
    kind: 'epiano',
    name: '일렉트릭 피아노',
    params: [
      pick('소리', 'body', '몸체', ['타인', '리드']),
      k('소리', 'bell', '벨'),
      k('소리', 'bark', '바크'),
      k('소리', 'decay', '여운'),
      k('소리', 'trem', '트레몰로', 0),
      k('소리', 'rate', '속도'),
      k('소리', 'tone', '톤'),
      ...effects(2),
      chorus,
    ],
  },
  {
    kind: 'organ',
    name: '오르간',
    params: [
      ...["16'", "5⅓'", "8'", "4'", "2⅔'", "2'", "1⅗'", "1⅓'", "1'"].map((label, i): KeyParam => ({ group: '드로바', id: `bar${i}`, label, min: 0, max: 8, default: i < 3 ? 8 : 0, step: 1 })),
      pick('소리', 'perc', '퍼커션', ['끔', '2배음', '3배음']),
      pick('소리', 'slow', '퍼커션 길이', ['짧게', '길게']),
      k('소리', 'chorus', '코러스', 0),
      k('소리', 'click', '클릭', 5),
      k('소리', 'drive', '드라이브', 2),
      pick('소리', 'rotary', '로터리', ['멈춤', '느리게', '빠르게'], 1),
      ...effects(2),
    ],
  },
  {
    kind: 'synth',
    name: '신디사이저',
    params: [
      pick(OSC, 'wave1', '파형 1', WAVES),
      pick(OSC, 'wave2', '파형 2', WAVES),
      k(OSC, 'pitch2', '음정 2', 0, { min: -24, max: 24, step: 1, show: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}` }),
      k(OSC, 'fine2', '미세 2', 1.5, { min: -10, show: (v) => `${v > 0 ? '+' : ''}${(v * 5).toFixed(0)} ¢` }),
      k(OSC, 'mix', '섞기'),
      k(OSC, 'sub', '서브', 0),
      k(OSC, 'noise', '노이즈', 0),
      k(OSC, 'unison', '겹치기', 1, { min: 1, max: 7, step: 1 }),
      k(OSC, 'spread', '퍼짐'),
      k(FILTER, 'cutoff', '컷오프', 7),
      k(FILTER, 'reso', '레조넌스', 2),
      k(FILTER, 'fenv', '곡선 양', 3, { min: -10 }),
      env(FILTER, 'fattack', '어택', 1),
      env(FILTER, 'fdecay', '디케이', 6),
      k(FILTER, 'fsustain', '서스테인', 4),
      env(AMP, 'attack', '어택', 1),
      env(AMP, 'decay', '디케이', 6),
      k(AMP, 'sustain', '서스테인', 8),
      env(AMP, 'release', '릴리즈', 5.5),
      k(MOVE, 'lfo', 'LFO 속도', 6, { show: (v) => `${(0.08 * 150 ** (v / 10)).toFixed(1)} Hz` }),
      k(MOVE, 'vibrato', '비브라토', 0),
      k(MOVE, 'wah', 'LFO 필터', 0),
      k(MOVE, 'glide', '글라이드', 0),
      pick(MOVE, 'mode', '발음', ['폴리', '모노', '레가토']),
      { ...chorus, default: 3 },
      k(AMP, 'touch', '터치', 5),
      k(OSC, 'fm', 'FM', 0),
      ...effects(2),
    ],
  },
]

export const INSTRUMENT = Object.fromEntries(INSTRUMENTS.map((i) => [i.kind, i])) as Record<KeyKind, KeyInstrument>

export const LEVEL: ParamDef = { id: 'level', label: '음량', min: -40, max: 6, default: 0, step: 0.1, unit: 'dB' }
export const PAN: ParamDef = { id: 'pan', label: '좌우', min: -10, max: 10, default: 0, show: (v) => (Math.abs(v) < 0.05 ? '가운데' : `${v < 0 ? 'L' : 'R'} ${Math.abs(v).toFixed(1)}`) }
export const TRANSPOSE: ParamDef = { id: 'transpose', label: '음정', min: -36, max: 36, default: 0, step: 1, show: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}` }

export const layerValue = (l: Layer, d: ParamDef) => l.values[d.id] ?? d.default

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const noteName = (n: number) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`
