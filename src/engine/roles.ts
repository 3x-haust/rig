import type { CatalogPedal, Control, Voicing } from '../gear/catalog'
import type { ParamDef } from '../gear/types'

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const num = (v: Voicing, key: string, def: number) => (typeof v[key] === 'number' ? (v[key] as number) : def)

export type Family =
  | 'overdrive-soft'
  | 'overdrive-transparent'
  | 'overdrive-amp'
  | 'distortion-hard'
  | 'fuzz-germanium'
  | 'fuzz-muff'
  | 'boost'
  | 'compressor'
  | 'noise-gate'
  | 'wah'
  | 'eq-graphic'
  | 'chorus'
  | 'phaser'
  | 'flanger'
  | 'tremolo'
  | 'vibe'
  | 'delay-digital'
  | 'delay-analog'
  | 'delay-tape'
  | 'reverb'
  | 'octave'
  | 'synth'
  | 'freeze'
  | 'multi'
  | 'volume'
  | 'bass-preamp'
  | 'thru'

export const DRIVE = new Set<Family>(['overdrive-soft', 'overdrive-transparent', 'overdrive-amp', 'distortion-hard', 'fuzz-germanium', 'fuzz-muff', 'boost'])
const TIME = new Set<Family>(['delay-digital', 'delay-analog', 'delay-tape', 'reverb', 'chorus', 'flanger', 'phaser', 'vibe', 'tremolo', 'octave'])

export const isDrive = (f: Family) => DRIVE.has(f) || f === 'bass-preamp'

interface ModelSpec {
  family: Family
  model: string
  options?: Record<string, string[]>
  live?: string[]
}

/**
 * Pedals whose controls a native model maps one by one (crates/rig-dsp/src/pedal/models.rs); their roles
 * are the control ids. `options` fills selector labels the catalog lacks, `live` keeps controls that look
 * like utilities but change the sound on this unit.
 */
export const MODELS: Record<string, ModelSpec> = {
  'boss-sy1': { family: 'synth', model: 'sy1', options: { mode: ['SEQ2', 'SEQ1', 'SFX2', 'SFX1', 'BELL', 'ORGN', 'STR', 'BASS', 'PAD', 'LEAD2', 'LEAD1'] } },
  'ehx-micro-synth': { family: 'synth', model: 'micro-synth' },
  'earthquaker-bit-commander': { family: 'synth', model: 'bit-commander' },
  'earthquaker-data-corrupter': { family: 'synth', model: 'data-corrupter' },
  'source-audio-c4': { family: 'synth', model: 'c4', live: ['preset'] },
  'ehx-superego': { family: 'freeze', model: 'superego' },
  'ehx-b9': { family: 'octave', model: 'b9' },
  'boss-ps6': { family: 'octave', model: 'ps6' },
  'ehx-pitchfork': { family: 'octave', model: 'pitchfork' },
  'earthquaker-rainbow-machine': { family: 'octave', model: 'rainbow-machine' },
  'digitech-ricochet': { family: 'octave', model: 'ricochet' },
  'digitech-whammy-dt': { family: 'octave', model: 'whammy-dt' },
  'eventide-pitchfactor': { family: 'octave', model: 'pitchfactor' },
  'ehx-pog2': { family: 'octave', model: 'pog2' },
}

/**
 * Multi-effects whose type selector picks a family (crates/rig-dsp/src/pedal/map.rs `multi_family`);
 * `options` names the types when the catalog has an endless encoder instead of a labelled selector.
 */
export const MULTI: Record<string, { selector: string; options?: string[] }> = {
  'strymon-mobius': { selector: 'type' },
  'line6-mm4': { selector: 'model' },
  'wampler-terraform': { selector: 'mode' },
  'ua-astra': { selector: 'type' },
  'eventide-modfactor': { selector: 'type', options: ['Chorus', 'Phaser', 'Q-Wah', 'Flanger', 'ModFilter', 'Rotary', 'TremoloPan', 'Vibrato', 'Undulator', 'RingMod'] },
}

interface DualPart {
  family?: string
  ids?: string[]
  shared?: string[] | 'all'
  roles?: Record<string, string>
  voicing?: Record<string, unknown>
}

/**
 * Pedals with two engines (crates/rig-dsp/src/pedal/map.rs `DualMap`): B is built from `b.ids` (plus
 * `shared`) as a pedal of `b.family`, switched by `on` (A by `a_on`; `!x` = when x is off) and routed by
 * `order`, whose positions map through `orders` (0 A→B, 1 B→A, 2 parallel). Without own controls B is a
 * copy of A; `timeScale` 0.75 puts a copied delay at a dotted eighth against A's quarter (the classic
 * dual-delay setting; the units store any time for B, so this is a stand-in).
 */
export const DUAL: Record<string, { a_on?: string; on?: string; order?: string; orders?: number[]; select?: { id: string; a: number[]; b: number[]; order: number[] }; a?: DualPart; b: DualPart }> = {
  'boss-dd500': { on: 'bypass_2', b: { shared: 'all', voicing: { timeScale: 0.75 } } },
  'keeley-halo': { on: 'bypass_2', b: { shared: 'all', voicing: { timeScale: 0.75 } } },
  'strymon-bigsky-mx': { on: 'bypass_2', b: { shared: 'all', roles: { predelay: 'util' } } },
  'chasebliss-dark-world': { on: 'bypass_2', order: 'routing', orders: [2, 0, 1], a: { roles: { mode_2: 'util' } }, b: { shared: 'all', roles: { mode: 'util', mode_2: 'mode' } } },
  'chasebliss-mood': { on: 'bypass_2', order: 'routing', orders: [2, 0, 0], a: { roles: { mode_2: 'util', modify_2: 'util' } }, b: { family: 'freeze', ids: ['mode_2', 'modify_2', 'length', 'mix', 'clock'], roles: { mode_2: 'mode', modify_2: 'character', length: 'decay', clock: 'rate' } } },
  'chasebliss-mood-mk2': { on: 'bypass_2', order: 'routing', orders: [2, 0, 0], a: { roles: { mode_2: 'util', modify_2: 'util' } }, b: { family: 'freeze', ids: ['mode_2', 'modify_2', 'length', 'mix', 'clock'], roles: { mode_2: 'mode', modify_2: 'character', length: 'decay', clock: 'rate' } } },
  'wampler-dualfusion': { a_on: 'bypass', on: 'bypass_2', order: 'routing', orders: [1, 2, 0], b: { ids: ['gain_2', 'volume_2', 'tone_2', 'voice_2'], roles: { gain_2: 'gain', volume_2: 'level', tone_2: 'tone', voice_2: 'voice' } } },
  'source-audio-ventris': { select: { id: 'routing', a: [1, 1, 0], b: [0, 1, 1], order: [0, 0, 0] }, b: { shared: 'all' } },
  'strymon-flint-v2': { on: 'bypass_2', b: { family: 'reverb', ids: ['decay', 'reverb', 'mix', 'color'], roles: { reverb: 'type', color: 'tone' } } },
  'keeley-super-mod-workstation': { on: 'bypass_2', b: { ids: ['mode_2', 'level_2', 'rate_2', 'depth_2', 'morph_2'], roles: { mode_2: 'mode', level_2: 'mix', rate_2: 'rate', depth_2: 'depth', morph_2: 'character' } } },
  'ua-max': { on: 'bypass_2', a: { roles: { type_2: 'util' } }, b: { shared: 'all', roles: { type: 'util', type_2: 'voice' } } },
  'ua-del-verb': { a_on: 'bypass', on: 'bypass_2', a: { family: 'delay-digital', roles: { color: 'tone', type: 'type' } }, b: { family: 'reverb', ids: ['level', 'type_2'], roles: { level: 'mix', type_2: 'type' } } },
  'source-audio-collider': { a_on: 'bypass', on: 'bypass_2', b: { family: 'reverb', shared: 'all', roles: { time: 'decay', feedback: 'util', subdivision: 'util' } } },
  'keeley-monterey': { on: 'bypass_2', order: 'order', b: { family: 'multi', ids: ['mode', 'depth', 'rate', 'level_2'], roles: { level_2: 'level' }, voicing: { selector: 'mode' } } },
  'keeley-dark-side': { on: 'bypass_2', order: 'order', b: { family: 'multi', ids: ['mode', 'depth', 'rate', 'level_2', 'blend'], roles: { level_2: 'level', blend: 'mix' }, voicing: { selector: 'mode' } } },
  'keeley-aria': { on: 'bypass_2', order: 'order', b: { family: 'overdrive-soft', ids: ['drive', 'level_2', 'tone_2', 'drive_range'], roles: { drive: 'gain', level_2: 'level', tone_2: 'tone', drive_range: 'gain' } } },
  'xotic-acplus': { on: 'bypass_2', order: 'order', b: { ids: ['gain_2', 'volume_2', 'boost'], roles: { gain_2: 'gain', volume_2: 'level', boost: 'boost_on' } } },
  'xotic-bbplus': { on: 'bypass_2', order: 'order', b: { family: 'overdrive-amp', ids: ['gain_2', 'volume_2', 'bass', 'mid', 'treble', 'comp_2'], roles: { gain_2: 'gain', volume_2: 'level', comp_2: 'clip' } } },
  'jhs-double-barrel-v4': { on: 'bypass_2', order: 'order', b: { ids: ['drive_2', 'volume_2', 'tone_2', 'gain_2'], roles: { drive_2: 'gain', volume_2: 'level', tone_2: 'tone', gain_2: 'gain' } } },
  'tech21-flyrig-5': { on: 'bypass_3', orders: [1], a: { roles: { bypass_2: 'sat_on' } }, b: { family: 'overdrive-amp', ids: ['drive_2', 'tone', 'level_3', 'boost', 'boost_2'], roles: { drive_2: 'gain', level_3: 'level', boost_2: 'boost_on' } } },
  'analogman-ardx20': { a_on: '!ab', on: 'ab', b: { ids: ['time_2', 'feedback_2', 'level_2'], roles: { time_2: 'time', feedback_2: 'feedback', level_2: 'mix' } } },
  'earthquaker-disaster-transport-sr': { a_on: 'delay_a', on: 'delay_b', b: { ids: ['time_2', 'feedback_2', 'mix_2'], roles: { time_2: 'time', feedback_2: 'feedback', mix_2: 'mix' } } },
  'mooer-ocean-machine': {
    a_on: 'delay_a',
    a: { roles: { delay_a_type: 'mode', time_2: 'time', feedback_2: 'feedback', tone_3: 'tone', mix_3: 'mix' } },
    b: {
      ids: ['time', 'feedback', 'tone_2', 'mix_2', 'delay_b_type', 'delay_b', 'reverb', 'shimmer', 'decay', 'tone', 'mix', 'reverb_type'],
      roles: { delay_b_type: 'mode', tone_2: 'tone', mix_2: 'mix' },
      voicing: { dual: { a_on: 'delay_b', on: 'reverb', a: { roles: { shimmer: 'util', decay: 'util', tone: 'util', mix: 'util', reverb_type: 'util' } }, b: { family: 'reverb', ids: ['shimmer', 'decay', 'tone', 'mix', 'reverb_type'], roles: { shimmer: 'character', reverb_type: 'type' } } } },
    },
  },
}

/** Per-pedal role corrections the generic naming rules get wrong. */
const ROLE_FIX: Record<string, Record<string, string>> = {
  'line6-helix': { bypass_2: 'util' },
  'line6-helix-lt': { bypass_2: 'util' },
  'analogman-ardx20': { ab: 'switch' },
  'earthquaker-disaster-transport-sr': { delay_a: 'switch', delay_b: 'switch' },
  'mooer-ocean-machine': { delay_a: 'switch', delay_b: 'switch', reverb: 'switch', delay_a_type: 'mode', delay_b_type: 'mode' },
  'ua-del-verb': { bypass: 'switch', bypass_2: 'switch' },
  'source-audio-collider': { bypass: 'switch', bypass_2: 'switch' },
  'wampler-dualfusion': { bypass: 'switch', bypass_2: 'switch', routing: 'order' },
  'source-audio-ventris': { routing: 'order' },
  'chasebliss-dark-world': { routing: 'order' },
  'chasebliss-mood': { routing: 'order' },
  'chasebliss-mood-mk2': { routing: 'order' },
  'strymon-volante': { ...Object.fromEntries([1, 2, 3, 4].flatMap((k) => [[`playback_${k}`, `head_${k}`], [`feedback_${k}`, `regen_${k}`]])), speed: 'tape_speed' },
  'chasebliss-generation-loss-mk2': { volume: 'level' },
  'line6-fm4': { mode_2: 'character' },
  'danelectro-back-talk': { speed: 'time' },
  'chasebliss-warped-vinyl-mk2': { shape_2: 'character' },
  'vox-bigbadwah': { drive: 'gain' },
  'keeley-compressor-4-knob': { clipping: 'input' },
  'xotic-acplus': { comp: 'clip' },
  'xotic-bbplus': { comp: 'clip' },
}

const FAMILY_FIX: Record<string, Family> = { 'source-audio-mercury': 'flanger' }

export function familyOf(p: CatalogPedal): Family {
  const m = MODELS[p.id]
  if (m) return m.family
  if (MULTI[p.id]) return 'multi'
  if (FAMILY_FIX[p.id]) return FAMILY_FIX[p.id]
  const f = p.dsp.family as Family | 'other'
  if (f !== 'other') return f
  switch (p.category) {
    case 'amp-sim':
    case 'preamp':
      return 'overdrive-amp'
    case 'pitch':
    case 'synth':
      return 'octave'
    case 'filter':
      return 'wah'
    case 'vibrato':
      return 'vibe'
    default:
      return 'thru'
  }
}

const ALIAS: Record<string, string> = {
  gain: 'gain',
  drive: 'gain',
  fuzz: 'gain',
  distortion: 'gain',
  dist: 'gain',
  overload: 'gain',
  gain_a: 'gain',
  drive_gain: 'gain',
  saturation: 'gain',
  grit: 'gain',
  sustain: 'sustain',
  drive2: 'gain2',
  gain_b: 'gain_b',
  gain_select: 'gain_select',
  boost: 'boost',
  boost_gain: 'boost',
  boost_level: 'level2',
  boost_tone: 'tone2',
  level: 'level',
  volume: 'level',
  output: 'level',
  master: 'level',
  drive_level: 'level',
  volume2: 'level2',
  tone2: 'tone2',
  drive_tone: 'tone',
  input: 'input',
  pickup: 'input',
  tone: 'tone',
  eq: 'tone',
  color: 'color',
  filter: 'filter',
  treble: 'treble',
  high: 'treble',
  presence: 'presence',
  bright: 'bright',
  bite: 'bite',
  growl: 'growl',
  grunt: 'grunt',
  bass: 'bass',
  low: 'bass',
  contour: 'bass',
  body: 'bass',
  mid: 'mid',
  mids: 'mid',
  middle: 'mid',
  mid_freq: 'mid_freq',
  mid_shift: 'mid_freq',
  bass_shift: 'bass_freq',
  frequency: 'freq',
  freq: 'freq',
  low_mid: 'lomid',
  lomids: 'lomid',
  lo_mid: 'lomid',
  high_mid: 'himid',
  himids: 'himid',
  hi_mid: 'himid',
  low_mid_freq: 'lomid_freq',
  lo_mids: 'lomid',
  lo_mid_freq: 'lomid_freq',
  hi_mids: 'himid',
  hi_mid_freq: 'himid_freq',
  high_mid_freq: 'himid_freq',
  mid_boost: 'mid_boost',
  bump: 'mid_boost',
  push: 'push',
  scoop: 'scoop',
  eq_shape: 'shape',
  shape: 'shape',
  shift: 'shape',
  blend: 'blend',
  mix: 'mix',
  dry: 'dry',
  wet: 'wet',
  mix2: 'echo_mix',
  time2: 'echo_time',
  rate: 'rate',
  speed: 'rate',
  depth: 'depth',
  intensity: 'depth',
  width: 'depth',
  wobble: 'depth',
  wow_flutter: 'depth',
  feedback: 'feedback',
  repeats: 'feedback',
  regen: 'feedback',
  reflect: 'feedback',
  resonance: 'resonance',
  time: 'time',
  delay: 'time',
  lag: 'manual',
  decay: 'decay',
  length: 'decay',
  reverb: 'decay',
  diffuse: 'diffuse',
  predelay: 'pre',
  pre: 'pre',
  drag: 'pre',
  attack: 'attack',
  release: 'release',
  attack_release: 'attack_release',
  ratio: 'ratio',
  threshold: 'threshold',
  thr: 'threshold',
  reduction: 'threshold',
  compression: 'amount',
  sensitivity: 'sens',
  sens: 'sens',
  position: 'position',
  pos: 'position',
  manual: 'manual',
  wave: 'wave',
  waveform: 'wave',
  mod: 'mod',
  q: 'q',
  range: 'range',
  bandwidth: 'hpf',
  hpf: 'hpf',
  low_cut: 'hpf',
  low_damp: 'hpf',
  lpf: 'lpf',
  high_cut: 'lpf',
  high_damp: 'damp',
  dampen: 'damp',
  tape_age: 'damp',
  bucket_loss: 'damp',
  octave_up: 'up',
  octave_down: 'down',
  octave_down2: 'down2',
  sub_octave: 'down',
  octave: 'down',
  pitch: 'pitch',
  interval: 'pitch',
  bias: 'bias',
  voltage: 'voltage',
  clipping: 'clip',
  gain_range: 'gain_range',
  gain_level: 'gain_range',
  crunch: 'crunch',
  dirt: 'crunch',
  gate: 'gate',
  mode: 'mode',
  type: 'type',
  voice: 'voice',
  character: 'character',
  channel: 'voice',
  mic: 'voice',
  amp: 'voice',
  tape_head: 'voice',
  tremolo_type: 'voice',
  reverb_type: 'type',
  x: 'character',
  param1: 'character',
  param2: 'character',
  subdivision: 'subdiv',
  half_speed: 'half',
  tone_bypass: 'tone_bypass',
  filter_matrix: 'freeze',
  rise_time: 'ramp',
  ramp_env: 'ramp',
  script: 'script',
  order: 'order',
  out_boost: 'out_boost',
  center_toggle: 'voice',
  select: 'util',
  store: 'util',
  save: 'util',
  routing: 'util',
  page_left: 'util',
  page_right: 'util',
  menu: 'util',
  home: 'util',
  view: 'util',
  action: 'util',
  record: 'util',
  bank_up: 'util',
  bank_down: 'util',
  fs_1: 'util',
  fs_2: 'util',
  ab: 'util',
  trails: 'util',
  tempo: 'util',
  hotswitch: 'util',
  joystick: 'character',
  encoder_1: 'util',
  encoder_2: 'util',
  encoder_3: 'util',
  size: 'decay',
  division: 'subdiv',
  tweak: 'character',
  tweez: 'character',
  xnob: 'character',
  ynob: 'character',
  modify: 'character',
  morph: 'character',
  texture: 'character',
  liveliness: 'character',
  stab: 'character',
  comp: 'amount',
  cab: 'voice',
  speaker: 'voice',
  model: 'voice',
  program: 'voice',
  variation: 'voice',
  shimmer: 'up',
  spread: 'depth',
  sweep: 'manual',
  wah: 'position',
  lf: 'lf',
  hf: 'hf',
  horn_cut: 'lpf',
  ultra_hi: 'bright',
  ultra_lo: 'bass_boost',
  boost_switch: 'boost_on',
  mode_led: 'util',
  upper_knob: 'character',
  eq_500: 'mid',
  spring: 'mix',
  room: 'mix',
  control_1: 'character',
  control_2: 'character',
  knob_1: 'character',
  knob_2: 'character',
  knob_3: 'character',
  button: 'util',
  freeze: 'freeze',
  di_ground: 'util',
  phase: 'util',
  loop_1: 'util',
  loop_2: 'util',
  both: 'util',
  di_cab_sim: 'util',
  exit: 'util',
  edit: 'util',
  rec: 'util',
  auto_rec: 'util',
  rec_mode: 'util',
  loop_up: 'util',
  loop_down: 'util',
  phones_1: 'util',
  phones_2: 'util',
  aux: 'util',
  aux_mode: 'util',
  kick: 'util',
  dwell: 'decay',
  glide: 'ramp',
  rise: 'ramp',
  wow: 'depth',
  eq_250: 'lomid',
  eq_1k: 'mid',
  eq_1k5: 'mid',
  eq_3k: 'himid',
  bass_boost: 'bass_boost',
}

const UTIL = /^(tap|favorite|preset.*|buffer|ground|phantom_ground|xlr_pad|display_mode|value|power|momentary|on_c|util)$/

const KEYWORDS: [RegExp, string][] = [
  [/gain|drive|fuzz|dist|dirt|grit|crunch|satur/, 'gain'],
  [/vol|level|output|master/, 'level'],
  [/treble|high|bright|presence/, 'treble'],
  [/bass|low|bottom|body|girth|growl/, 'bass'],
  [/mid/, 'mid'],
  [/tone|color|colour/, 'tone'],
  [/blend|mix/, 'blend'],
  [/rate|speed/, 'rate'],
  [/depth|width|intens/, 'depth'],
  [/time|delay/, 'time'],
  [/decay|length|verb/, 'decay'],
  [/feedback|repeat|regen/, 'feedback'],
  [/attack/, 'attack'],
  [/release/, 'release'],
  [/sens/, 'sens'],
  [/filter|cutoff/, 'filter'],
]

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

function labelSection(fam: Family, label: string) {
  const L = label.toLowerCase()
  if (/satur/.test(L)) return 'sat_on'
  if (/reverb|\bverb/.test(L)) return fam === 'reverb' ? 'core_on' : 'amb_on'
  if (/delay|doubletrack|echo/.test(L)) return fam.startsWith('delay') ? 'core_on' : 'amb_on'
  if (/trem/.test(L) && fam === 'tremolo') return 'core_on'
  if (/boost/.test(L)) return 'boost_on'
  return null
}

export function sectionsByLabel(p: CatalogPedal) {
  const fam = familyOf(p)
  const fs = (p.controls ?? []).filter((c) => c.type === 'footswitch' && /^(bypass|on)(_\d)?$/.test(c.param ?? ''))
  return fs.length > 1 && fs.every((c) => labelSection(fam, c.label)) ? fs : []
}

function sectionRole(n: string, type: string | undefined, names: string[], fam?: Family, label = '') {
  if (type !== 'footswitch' && type !== 'button') return null
  if (fam && /^(bypass|on)(_\d)?$/.test(n)) {
    const byLabel = labelSection(fam, label)
    if (byLabel && names.filter((x) => /^(bypass|on)(_\d)?$/.test(x)).length > 1) return byLabel
  }
  const m = n.match(/^(?:bypass|on)_?(.*)$/)
  const what = m ? m[1] : n
  if (/^boost_\d$/.test(n)) return 'boost_on'
  if (!m && n !== 'boost' && n !== 'distortion') return null
  if (/^(drive|tremolo|doubletracker|distortion|a)$/.test(what)) return 'core_on'
  if (/^(boost)$/.test(what)) return names.some((x) => /drive2|volume2|tone2/.test(x)) ? 'stage2_on' : 'boost_on'
  if (/^(reverb)$/.test(what)) return 'amb_on'
  if (/^(saturation)$/.test(what)) return 'sat_on'
  if (/^(2|3|b)$/.test(what)) return 'stage2_on'
  if (/^(c)$/.test(what)) return 'util'
  return null
}

export function roleOf(fam: Family, name: string, names: string[], label = '', type?: string): string {
  const n0 = name.toLowerCase().replace(/[\s.-]+/g, '_')
  const band = n0.match(/^band_(\d+)(k?)$/)
  if (band) return `band:${Number(band[1]) * (band[2] ? 1000 : 1)}`
  const sec = sectionRole(n0, type, names, fam, label)
  if (sec) return sec
  if (/_led$/.test(n0) || UTIL.test(n0) || (type === 'button' && /^(up|down)$/.test(n0))) return 'util'
  const suffix = n0.match(/^(.+?)_?(\d)$/)
  const joined = suffix ? `${suffix[1]}${suffix[2]}` : n0
  const n = ALIAS[n0] ? n0 : ALIAS[joined] ? joined : suffix && !/^band/.test(n0) ? suffix[1] : n0
  if (UTIL.test(n)) return 'util'
  const L = label.toUpperCase()
  const aliased = (m: string) => ALIAS[m.toLowerCase()] ?? m.toLowerCase()
  const has = (x: string) => names.some((m) => aliased(m) === x)
  let r = ALIAS[n]
  if (!r) {
    const hay = `${n} ${label.toLowerCase()}`
    r = KEYWORDS.find(([re]) => re.test(hay))?.[1] ?? 'character'
  }
  const time = TIME.has(fam)
  if (/\bDRY\b|DIRECT|CLEAN VOL/.test(L) && r !== 'dry') return 'dry'
  if (/E\.? ?LEVEL|ECHO|EFFECT|\bFX\b|DELAY LEVEL/.test(L) && (r === 'level' || r === 'mix')) return fam === 'wah' ? 'wet' : time && fam !== 'tremolo' ? 'mix' : 'wet'
  if (r === 'sustain') r = fam === 'compressor' ? 'amount' : 'gain'
  if (r === 'sens') r = fam === 'compressor' ? 'amount' : fam === 'wah' || fam === 'volume' ? 'sens' : 'input'
  if (r === 'color') r = fam === 'phaser' || fam === 'flanger' ? 'feedback' : 'tone'
  if (r === 'resonance') r = fam === 'wah' ? 'q' : fam === 'phaser' || fam === 'flanger' || fam === 'chorus' ? 'feedback' : 'q'
  if (r === 'freq') r = has('mid') ? 'mid_freq' : fam === 'wah' ? 'position' : 'manual'
  if (r === 'gain') {
    if (fam === 'compressor') r = 'amount'
    else if (fam === 'noise-gate') r = 'threshold'
    else if (fam === 'wah' || fam === 'volume') r = 'sens'
    else if (fam === 'octave' && !has('up') && !has('down')) r = 'wet'
  }
  if (time && fam !== 'tremolo' && fam !== 'octave') {
    if (fam === 'reverb' && r === 'time') r = 'decay'
    if ((fam === 'flanger' || fam === 'chorus') && r === 'time') r = 'manual'
    if (fam === 'flanger' && r === 'range') r = 'manual'
    if (r === 'level' && !has('mix') && !has('blend') && n !== 'output' && n !== 'master') r = 'mix'
    if (r === 'blend') r = 'mix'
  }
  if (fam === 'octave' && r === 'level' && !has('dry') && (has('up') || has('down'))) r = 'dry'
  if (fam === 'octave' && r === 'blend') r = 'mix'
  if (fam === 'compressor') {
    if (r === 'threshold' && !has('input')) r = 'amount'
    if (r === 'mix') r = 'blend'
  }
  if (fam === 'noise-gate' && (r === 'amount' || r === 'sens')) r = 'threshold'
  if ((fam === 'noise-gate' || fam === 'compressor') && r === 'decay') r = 'release'
  if (fam === 'wah') {
    if (r === 'filter' && !has('position')) r = 'position'
    if (r === 'mix') r = 'blend'
  }
  if (fam === 'volume' && r === 'level' && !has('position')) r = 'position'
  if (fam === 'tremolo' && r === 'mix' && !has('depth')) r = 'depth'
  if (fam === 'tremolo' && r === 'level' && !has('depth') && !has('mix') && !has('intensity')) r = 'depth'
  if (fam === 'tremolo' && r === 'shape') r = 'wave'
  if (isDrive(fam) && r === 'mix') r = 'blend'
  if ((isDrive(fam) || fam === 'bass-preamp') && r === 'mod' && !has('rate') && !has('depth')) r = 'character'
  if (fam === 'boost' && r === 'level' && !has('gain') && !has('boost')) r = 'gain'
  if (fam === 'boost' && r === 'boost' && !has('gain')) r = 'gain'
  if (r === 'type' && fam !== 'reverb' && !fam.startsWith('delay')) r = 'voice'
  return r
}

const k = (id: string, label: string, def = 5, extra: Partial<ParamDef> = {}): ParamDef => ({ id, label, min: 0, max: 10, default: def, step: 0.1, ...extra })

const ROLE_DEFAULT: Record<string, number> = {
  gain: 5,
  level: 5,
  tone: 5,
  filter: 4,
  mix: 4,
  wet: 6,
  up: 5,
  down: 6,
  down2: 0,
  dry: 8,
  feedback: 4,
  time: 5,
  decay: 5,
  rate: 4,
  depth: 6,
  pre: 1,
  amount: 5,
  threshold: 4,
  position: 5,
  blend: 6,
  attack: 5,
  release: 5,
  sens: 5,
}

const FLOOR: Record<string, number> = { level: 0.3, level2: 0.3, mix: 0.2, wet: 0.25, position: 0.35, dry: 0.2 }

const CEIL: Record<string, number> = { level: 0.8, level2: 0.8, amount: 0.8, up: 0.8 }

const SECTION = new Set(['core_on', 'boost_on', 'stage2_on', 'amb_on', 'sat_on'])

export const CONT = new Set(['depth', 'pre', 'rate', 'time', 'decay', 'feedback', 'tone', 'mix', 'q', 'range', 'manual', 'hpf', 'lpf', 'damp'])

function defaultsFor(fam: Family): ParamDef[] {
  if (DRIVE.has(fam)) return fam === 'boost' ? [k('gain', 'BOOST', 5), k('tone', 'TONE')] : [k('gain', 'GAIN'), k('tone', 'TONE'), k('level', 'LEVEL')]
  switch (fam) {
    case 'bass-preamp':
      return [k('blend', 'BLEND', 6), k('gain', 'DRIVE'), k('bass', 'BASS'), k('treble', 'TREBLE'), k('level', 'LEVEL')]
    case 'compressor':
      return [k('amount', 'SUSTAIN'), k('level', 'LEVEL')]
    case 'noise-gate':
      return [k('threshold', 'THRESHOLD', 4)]
    case 'wah':
      return [k('position', 'POSITION'), k('q', 'Q')]
    case 'eq-graphic':
      return []
    case 'chorus':
    case 'vibe':
    case 'phaser':
      return [k('rate', 'RATE', 4), k('depth', 'DEPTH', 6)]
    case 'flanger':
      return [k('manual', 'MANUAL', 4), k('depth', 'WIDTH', 6), k('rate', 'SPEED', 3), k('feedback', 'REGEN', 5)]
    case 'tremolo':
      return [k('rate', 'RATE', 5), k('depth', 'DEPTH', 6)]
    case 'delay-digital':
    case 'delay-analog':
    case 'delay-tape':
      return [k('time', 'TIME'), k('feedback', 'REPEATS', 4), k('mix', 'MIX', 4)]
    case 'reverb':
      return [k('decay', 'DECAY'), k('tone', 'TONE', 6), k('mix', 'MIX', 3)]
    case 'octave':
      return [k('wet', 'EFFECT', 6), k('dry', 'DRY', 8)]
    case 'volume':
      return [k('position', 'VOLUME', 8)]
    default:
      return [k('level', 'LEVEL')]
  }
}

const SHORT: Record<string, string> = { feedback: 'F.BACK', predelay: 'PRE' }

export interface PedalParams {
  params: ParamDef[]
  roles: Record<string, string>
  controls: Map<string, Control>
}

export function bandsOf(v: Voicing): number[] {
  return Array.isArray(v.bandsHz) ? (v.bandsHz as number[]) : [100, 200, 400, 800, 1600, 3200, 6400]
}

const MAIN_BYPASS = /^(bypass|on)$/

const mainCache = new WeakMap<CatalogPedal, Set<Control>>()

export function mainBypass(p: CatalogPedal): Set<Control> {
  const hit = mainCache.get(p)
  if (hit) return hit
  const cs = p.controls ?? []
  const sections = new Set(sectionsByLabel(p))
  const main = new Set(cs.filter((c) => (c.type === 'footswitch' || c.type === 'led') && !sections.has(c) && (!c.param || MAIN_BYPASS.test(c.param))))
  if (![...main].some((c) => c.type === 'footswitch')) {
    const alt = cs.find((c) => c.type === 'footswitch' && /^(preset_?a?|favorite)$/.test(c.param ?? ''))
    if (alt) main.add(alt)
  }
  mainCache.set(p, main)
  return main
}

export function controlIds(p: CatalogPedal): (string | undefined)[] {
  const used = new Set<string>()
  const main = mainBypass(p)
  return (p.controls ?? []).map((c, i) => {
    if (c.type === 'led' || c.type === 'display') return undefined
    if (main.has(c)) return undefined
    const base = c.param || slugify(c.label) || `${c.type}${i}`
    let id = base
    for (let j = 2; used.has(id); j++) id = `${base}_${j}`
    used.add(id)
    return id
  })
}

export const sweepOf = (c: Control, n?: number) => c.sweep ?? (n && n > 1 ? Math.min(300, (n - 1) * 30) : 300)

const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180

export function photoT(c: Control, n?: number) {
  const s = sweepOf(c, n)
  return clamp((c.angle ?? 0) / s + 0.5, 0, 1)
}

export function photoIndex(c: Control, n: number) {
  if (c.angles?.length === n) {
    let best = 0
    c.angles.forEach((a, i) => {
      if (Math.abs(wrap(a - (c.angle ?? 0))) < Math.abs(wrap(c.angles![best] - (c.angle ?? 0)))) best = i
    })
    return best
  }
  if (typeof c.value === 'number') return clamp(Math.round(c.value), 0, n - 1)
  return Math.round(photoT(c, n) * (n - 1))
}

export function pointerAngle(c: Control, t: number, n?: number) {
  if (n && c.angles?.length === n) {
    const i = clamp(Math.round(t * (n - 1)), 0, n - 1)
    return c.angles[i]
  }
  return (t - 0.5) * sweepOf(c, n)
}

export function photoAngle(c: Control, n?: number) {
  if (n && c.angles?.length === n) {
    const i = photoIndex(c, n)
    return c.angles[i] + wrap((c.angle ?? c.angles[i]) - c.angles[i])
  }
  if (c.angle === undefined && n && typeof c.value === 'number') return pointerAngle(c, c.value / (n - 1), n)
  return c.angle ?? 0
}

const AMP_DECOR = /^(power|standby|output|impedance|ohms|speaker_out|bias|line_out|di_.*)(_\d)?$/

/** The type names a TYPE/MODE encoder steps through, read off the LEDs around it. */
function ledNames(p: CatalogPedal) {
  return (p.controls ?? [])
    .filter((c) => c.type === 'led' && c.label && /_led(_\d+)?$/.test(c.param ?? '') && !/^(on|tap|preset|status|option|a|b|infinite|peak|tempo|repeat|fav|speed|delay|reverb|boost|plexi|sansamp|drift|inductor|type)_/.test(c.param ?? ''))
    .map((c) => c.label!)
    .filter((l) => !/^(on|on \/ off|tap|beat|status|preset|option|peak|tempo|a|b|infinite|\d+|bypass|check)$/i.test(l.trim()))
}

export function pedalParams(p: CatalogPedal): PedalParams {
  const fam = familyOf(p)
  const params: ParamDef[] = []
  const roles: Record<string, string> = {}
  const controls = new Map<string, Control>()
  const ids = controlIds(p)
  const cs = (p.controls ?? []).map((c, i) => ({ c, id: ids[i] })).filter((x): x is { c: Control; id: string } => Boolean(x.id) && !(p.kind === 'amp' && AMP_DECOR.test(x.c.param ?? '')))
  const names = cs.map((x) => x.c.param || x.id)
  const range = typeof p.dsp.voicing.rangeDb === 'number' ? p.dsp.voicing.rangeDb : 15
  const amp = p.kind === 'amp' ? ampContext(p, names) : null
  const model = MODELS[p.id]
  for (const { c, id } of cs) {
    const base = roleOf(fam, c.param || id, names, c.label, c.type)
    const role = ROLE_FIX[p.id]?.[id] ?? (model ? (base === 'util' && !model.live?.includes(id) ? 'util' : id) : amp ? ampRole(amp, c.param || id, base) : base)
    const label = (c.label || SHORT[c.param ?? ''] || (c.param ?? id).replace(/_/g, ' ')).toUpperCase()
    let def: ParamDef
    if (c.type === 'switch' || c.type === 'button' || c.type === 'footswitch') {
      const n = c.type === 'switch' ? Math.max(2, c.positions ?? c.options?.length ?? 2) : 2
      const at = c.type === 'switch' ? photoIndex(c, n) : 0
      def = { id, label, min: 0, max: n - 1, default: SECTION.has(role) ? 1 : at, step: 1, kind: c.type === 'switch' ? (n > 3 ? 'knob' : 'switch') : 'button', options: c.options }
    } else if (c.type === 'knob' && (c.positions ?? 0) >= 2) {
      const n = c.positions!
      def = { id, label, min: 0, max: n - 1, default: photoIndex(c, n), step: 1, kind: 'knob', options: c.options?.length === n && c.options.some(Boolean) ? c.options : undefined }
    } else if (c.type === 'slider' && (role.startsWith('band:') || (fam === 'eq-graphic' && (role === 'level' || role === 'gain')))) {
      def = { id, label, min: -range, max: range, default: typeof c.value === 'number' ? Math.round((c.value * 2 - 1) * range * 2) / 2 : 0, step: 0.5, kind: 'slider', unit: 'dB' }
    } else {
      const kind = c.type === 'slider' ? 'slider' : c.type === 'treadle' ? 'treadle' : undefined
      const t = Math.min(Math.max(c.type === 'knob' && p.kind !== 'amp' ? photoT(c) : typeof c.value === 'number' ? clamp(c.value, 0, 1) : (ROLE_DEFAULT[role] ?? 5) / 10, FLOOR[role] ?? 0), CEIL[role] ?? 1)
      def = k(id, label, Math.round(t * 100) / 10, kind ? { kind } : {})
    }
    const leds = ledNames(p)
    if (c.type === 'knob' && !c.positions && (role === 'type' || role === 'mode') && leds.length >= 3) def = { id, label, min: 0, max: leds.length - 1, default: 0, step: 1, kind: 'knob', options: leds }
    const opts = model?.options?.[id]
    if (opts && def.max - def.min + 1 === opts.length) def.options = opts
    const multi = MULTI[p.id]
    if (multi?.options && id === multi.selector) def = { id, label, min: 0, max: multi.options.length - 1, default: 0, step: 1, kind: 'knob', options: multi.options }
    params.push(def)
    roles[id] = role
    controls.set(id, c)
  }
  if (!p.controls) {
    const list =
      fam === 'eq-graphic'
        ? [
            ...bandsOf(p.dsp.voicing).map((f) => ({ id: `band_${f}`, label: f >= 1000 ? `${f / 1000}k` : `${f}`, min: -range, max: range, default: 0, step: 0.5, kind: 'mini' as const, unit: 'dB' })),
            { id: 'level', label: 'LEVEL', min: -range, max: range, default: 0, step: 0.5, kind: 'mini' as const, unit: 'dB' },
          ]
        : defaultsFor(fam)
    for (const d of list) {
      params.push(d)
      roles[d.id] = roleOf(fam, d.id, list.map((x) => x.id))
    }
  }
  return { params, roles, controls }
}

interface AmpContext {
  gainByChannel: Set<string>
  trem: boolean
}

const channelOf = (n: string) => n.match(/_(\d)$/)?.[1] ?? (n.match(/_(od1|od2|crunch|clean)$/)?.[1] ?? '1')

function ampContext(p: CatalogPedal, names: string[]): AmpContext {
  const gains = new Set(names.filter((n) => /^(gain|drive)(_|$)/.test(n)).map(channelOf))
  return {
    gainByChannel: gains,
    trem: names.includes('speed') && !/\bjc-|katana/i.test(`${p.id} ${p.name}`),
  }
}

/**
 * Amp panels name things differently from pedals: preamp VOLUME is the gain stage on master-volume
 * amps, SPEED/INTENSITY is the tremolo ("vibrato" on Fenders), REVERB is the spring tank, DEPTH/RESONANCE
 * is the power-amp low end, CUT the power-amp treble cut.
 */
function ampRole(a: AmpContext, name: string, role: string) {
  const n = name.toLowerCase()
  if (/^(normal_|vibrato_)?volume(_\w+)?$/.test(n)) return a.gainByChannel.has(channelOf(n)) ? 'level' : 'gain'
  if (/^master(_\d)?$|^attenuator$|^power_(scale|control|mode)(_\d)?$/.test(n)) return 'level'
  if (a.trem && n === 'speed') return 'trem_rate'
  if (a.trem && /^(intensity|depth)$/.test(n)) return 'trem_depth'
  if (/^reverb_tone$/.test(n)) return 'reverb_tone'
  if (/^reverb(_\w+)?$/.test(n) && !/select/.test(n)) return 'reverb'
  if (/^(resonance|depth|thump|depth_punch|deep|bottom(_\d)?|girth|depth_boost)$/.test(n)) return 'resonance'
  if (/^cut$/.test(n)) return 'cut'
  if (/^(channel|channel_\d|ch\d|channel_select)$/.test(n)) return 'channel'
  if (/^mute$/.test(n)) return 'mute'
  if (/^(pad|input_mode)$/.test(n)) return 'pad'
  if (/^(shift|scoop|contour(_\d)?)$/.test(n)) return 'scoop'
  if (n === 'mid_lean_bold') return 'switch'
  if (n === 'mod') return 'mod'
  if (/^(limiter|compressor|compression|comp_on)$/.test(n)) return 'amount'
  if (/^(noise_gate)$/.test(n)) return 'gate'
  if (/^eq_(250hz|500hz|1_5khz|3khz)$/.test(n)) return { eq_250hz: 'lomid', eq_500hz: 'mid', eq_1_5khz: 'himid', eq_3khz: 'presence' }[n]!
  if (/^solo(_\d)?$/.test(n) && role !== 'channel') return 'solo'
  if (/^(fx_loop|loop|loop_volume|channel_insert|midi_program|shift_copy|cabinet_bypass|vu_meter|balance|crossover|biamp|bridge|preamp_defeat)$/.test(n)) return 'util'
  return role
}

/**
 * Amps with a channel switch: which controls belong to which channel, so the knobs of the channels
 * that are not selected do nothing (as on the amp). `<x>_select` / `<x>_ab` pick between x and x_2.
 */
export function selectorsOf(p: CatalogPedal, params: ParamDef[], roles: Record<string, string>) {
  if (p.kind !== 'amp') return []
  const ids = params.map((d) => d.id)
  const out: { id: string; groups: string[][]; buttons?: string[] }[] = []
  const num = (id: string) => Number(id.match(/(\d)$/)?.[1] ?? 1)
  const buttons = params.filter((d) => roles[d.id] === 'channel' && d.step === 1 && d.max - d.min === 1 && /^(channel|ch)_?\d?$/.test(d.id))
  const sel = buttons.length >= 2 ? undefined : params.find((d) => roles[d.id] === 'channel' && d.step === 1 && d.max >= 1)
  if (buttons.length >= 2) {
    const others = ids.filter((id) => roles[id] !== 'channel')
    const groups = buttons.map((b) => (num(b.id) === 1 ? others.filter((id) => !/_\d$/.test(id) && ids.includes(`${id}_2`)) : others.filter((id) => id.endsWith(`_${num(b.id)}`))))
    if (groups.filter((g) => g.length).length > 1) out.push({ id: buttons[0].id, buttons: buttons.map((b) => b.id), groups })
  }
  if (sel) {
    const n = Math.round(sel.max - sel.min) + 1
    const suffixed = (k: number) => ids.filter((id) => id !== sel.id && roles[id] !== 'channel' && (k === 0 ? !/_\d$/.test(id) && ids.includes(`${id}_2`) : id.endsWith(`_${k + 1}`)))
    const groups = Array.from({ length: n }, (_, k) => suffixed(k))
    // An unsuffixed control set among channel k's knobs on the panel (Bassman 800 MID FREQ) is channel k's.
    for (const [i, id] of ids.entries()) {
      if (/_\d$/.test(id) || roles[id] === 'channel' || groups.some((g) => g.includes(id))) continue
      const k = groups.findIndex((g, gi) => gi > 0 && ids.slice(0, i).some((x) => g.includes(x)) && ids.slice(i + 1).some((x) => g.includes(x)))
      if (k > 0) groups[k].push(id)
    }
    if (groups.filter((g) => g.length).length > 1) out.push({ id: sel.id, groups })
  }
  for (const d of params) {
    const ab = d.id.match(/^(.+)_([a-z]+)_([a-z]+)$/)
    if (ab && d.step === 1 && ids.includes(`${ab[1]}_${ab[2]}`) && ids.includes(`${ab[1]}_${ab[3]}`)) out.push({ id: d.id, groups: [[`${ab[1]}_${ab[2]}`], [`${ab[1]}_${ab[3]}`]] })
  }
  for (const d of params) {
    const m = d.id.match(/^(.+)_(select|ab)$/)
    if (!m || d.step !== 1) continue
    const a = ids.filter((id) => id === m[1] || id.startsWith(`${m[1]}_`) && !/(select|ab)$/.test(id))
    if (a.length >= 2) out.push({ id: d.id, groups: a.slice(0, Math.round(d.max - d.min) + 1).map((x) => [x]) })
  }
  return out
}

/** A switch sharing a knob's role (DRIVE ON, CONTOUR, a second BRIGHT) moves that role a third of the way. */
const SWITCH_STEP = 0.3

/** Roles whose first control picks a voicing by position or label: a knob sharing the role stays second. */
const PICKS = new Set(['mode', 'type', 'voice', 'clip', 'channel', 'subdiv', 'character', 'gain_range'])

export class RoleView {
  private byRole = new Map<string, ParamDef[]>()
  constructor(
    defs: ParamDef[],
    roles: Record<string, string>,
    public values: Record<string, number> = {},
  ) {
    for (const d of defs) {
      const r = roles[d.id] ?? d.id
      const list = this.byRole.get(r) ?? []
      list.push(d)
      this.byRole.set(r, list)
    }
    for (const [r, l] of this.byRole) if (!PICKS.has(r)) l.sort((a, b) => Number(a.step === 1) - Number(b.step === 1))
  }
  has(role: string) {
    return this.byRole.has(role)
  }
  def(role: string) {
    return this.byRole.get(role)?.[0]
  }
  all(role: string) {
    return this.byRole.get(role) ?? []
  }
  private tOf(role: string, d: ParamDef, v: number) {
    const n = d.max - d.min + 1
    if (d.step === 1 && n <= 4 && CONT.has(role)) return (Math.round(v - d.min) + 0.5) / n
    return clamp((v - d.min) / (d.max - d.min || 1), 0, 1)
  }
  t(role: string, fallback: number, i = 0) {
    const list = this.byRole.get(role)
    const d = list?.[i]
    if (!d) return fallback
    let t = this.tOf(role, d, this.values[d.id] ?? d.default)
    if (i === 0 && role.endsWith('_on')) return Math.max(t, ...list!.map((o) => this.tOf(role, o, this.values[o.id] ?? o.default)))
    if (i === 0 && list!.length > 1)
      for (const o of list!.slice(1)) t += (o.step === 1 ? SWITCH_STEP : 1) * (this.tOf(role, o, this.values[o.id] ?? o.default) - this.tOf(role, o, o.default))
    return clamp(t, 0, 1)
  }
  rawAt(role: string, i: number) {
    const d = this.byRole.get(role)?.[i]
    return d ? (this.values[d.id] ?? d.default) - d.min : 0
  }
  raw(role: string, fallback: number) {
    const d = this.byRole.get(role)?.[0]
    if (!d) return fallback
    return this.values[d.id] ?? d.default
  }
  on(role: string, fallback = true) {
    const d = this.byRole.get(role)?.[0]
    if (!d) return fallback
    return (this.values[d.id] ?? d.default) >= 0.5
  }
  option(role: string) {
    const d = this.byRole.get(role)?.[0]
    if (!d?.options?.length) return ''
    return d.options[Math.round(this.raw(role, 0))] ?? ''
  }
  roles() {
    return [...this.byRole.keys()]
  }
}

export const shelvesOf = (p: CatalogPedal) => ({
  bassHz: num(p.dsp.voicing, 'bassShelfHz', num(p.dsp.voicing, 'lowShelfHz', 100)),
  trebleHz: num(p.dsp.voicing, 'trebleShelfHz', num(p.dsp.voicing, 'highShelfHz', 3000)),
})

const INERT: [RegExp, string][] = [
  [/^(power|standby|power_.*|on_c)$/, 'power or standby'],
  [/tap|tempo/, 'tap tempo (RIG sets tempo with the TAP footswitch)'],
  [/^(rec|record|auto_rec|rec_mode|loop_up|loop_down|exit|store|save)$/, 'looper or preset memory buttons'],
  [/preset|favorite|bank|program|midi|select|^fs_\d$|^ab$|^presets$/, 'preset or bank selection on the unit'],
  [/menu|home|page|view|action|edit|encoder|value|display|mode_led/, 'screen navigation on the unit'],
  [/loop_\d|both|routing|phase|ground|buffer|phantom|xlr|di_|phones|aux|kick|hotswitch|trails/, 'routing, jacks and outputs (no effect on this signal)'],
  [/momentary|latch|flex/, 'footswitch latch, momentary or performance (FLEX) behaviour'],
]

/** Why a control does nothing to the sound on the real unit either, or null when it should change the sound. */
export function inertReason(id: string, role: string, options?: (string | null | undefined)[]): string | null {
  const opts = (options ?? []).filter(Boolean).map((o) => String(o).toUpperCase())
  if (opts.length > 1 && opts.every((o) => /^(UN)?LATCH$|^MOMENTARY$|^BYPASS$|^ALT$/.test(o))) return 'footswitch latch or momentary behaviour'
  if (opts.length > 1 && opts.every((o) => /^(VIBRATO|TONEPRINT|LATCH)$/.test(o))) return 'footswitch latch behaviour; TONEPRINT loads a user-made preset over USB'
  if (opts.length > 1 && opts.every((o) => /^(MUTE|REDUCTION)$/.test(o))) return 'what the footswitch does (MUTE turns it into a tuner mute)'
  if (/^(encoder_\d|joystick|expression|page_(left|right)|home|view|action)$/.test(id)) return 'screen navigation on the unit'
  if (/^phones(_\d)?$/.test(id)) return 'headphone output level'
  if (/^(ch\d|bank)$/.test(id) && role !== 'util') return 'preset or bank selection on the unit'
  if (/^(drums|rhythm_level|bass)$/.test(id) && role === 'character') return 'backing band level (RIG does not generate the accompaniment)'
  if (/^(bypass_button|fs_\d|fs_[a-d])$/.test(id) && role !== 'util') return 'preset or bank selection on the unit'
  if (role === 'solo') return 'solo level: acts only while the solo footswitch (not on the panel) is pressed'
  if (role === 'ramp') return 'acts only while the effect is switched on or between speeds (rise/ramp time)'
  if (role !== 'util' && !/^(momentary|latch|tap|tempo|flex)$/.test(id)) return null
  if (/^bypass_\d$/.test(id)) return 'footswitch assigned per preset on the unit'
  const n = id.toLowerCase()
  return INERT.find(([re]) => re.test(n))?.[1] ?? 'no effect on the sound'
}
