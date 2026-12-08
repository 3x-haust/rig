import type { CatalogPedal, Control, Voicing } from '../audio/catalog'
import type { ParamDef } from '../audio/types'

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
  | 'volume'
  | 'bass-preamp'
  | 'thru'

export const DRIVE = new Set<Family>(['overdrive-soft', 'overdrive-transparent', 'overdrive-amp', 'distortion-hard', 'fuzz-germanium', 'fuzz-muff', 'boost'])
const TIME = new Set<Family>(['delay-digital', 'delay-analog', 'delay-tape', 'reverb', 'chorus', 'flanger', 'phaser', 'vibe', 'tremolo', 'octave'])

export const isDrive = (f: Family) => DRIVE.has(f) || f === 'bass-preamp'

export function familyOf(p: CatalogPedal): Family {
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

export function pedalParams(p: CatalogPedal): PedalParams {
  const fam = familyOf(p)
  const params: ParamDef[] = []
  const roles: Record<string, string> = {}
  const controls = new Map<string, Control>()
  const ids = controlIds(p)
  const cs = (p.controls ?? []).map((c, i) => ({ c, id: ids[i] })).filter((x): x is { c: Control; id: string } => Boolean(x.id) && !(p.kind === 'amp' && AMP_DECOR.test(x.c.param ?? '')))
  const names = cs.map((x) => x.c.param || x.id)
  const range = typeof p.dsp.voicing.rangeDb === 'number' ? p.dsp.voicing.rangeDb : 15
  for (const { c, id } of cs) {
    const role = roleOf(fam, c.param || id, names, c.label, c.type)
    const label = (c.label || SHORT[c.param ?? ''] || (c.param ?? id).replace(/_/g, ' ')).toUpperCase()
    let def: ParamDef
    if (c.type === 'switch' || c.type === 'button' || c.type === 'footswitch') {
      const n = c.type === 'switch' ? Math.max(2, c.positions ?? c.options?.length ?? 2) : 2
      const at = c.type === 'switch' ? photoIndex(c, n) : 0
      def = { id, label, min: 0, max: n - 1, default: SECTION.has(role) ? 1 : at, step: 1, kind: c.type === 'switch' ? (n > 3 ? 'knob' : 'switch') : 'button', options: c.options }
    } else if (c.type === 'knob' && (c.positions ?? 0) > 2) {
      const n = c.positions!
      def = { id, label, min: 0, max: n - 1, default: photoIndex(c, n), step: 1, kind: 'knob', options: c.options?.length === n && c.options.some(Boolean) ? c.options : undefined }
    } else if (c.type === 'slider' && (role.startsWith('band:') || (fam === 'eq-graphic' && (role === 'level' || role === 'gain')))) {
      def = { id, label, min: -range, max: range, default: typeof c.value === 'number' ? Math.round((c.value * 2 - 1) * range * 2) / 2 : 0, step: 0.5, kind: 'slider', unit: 'dB' }
    } else {
      const kind = c.type === 'slider' ? 'slider' : c.type === 'treadle' ? 'treadle' : undefined
      const t = Math.min(Math.max(c.type === 'knob' && p.kind !== 'amp' ? photoT(c) : typeof c.value === 'number' ? clamp(c.value, 0, 1) : (ROLE_DEFAULT[role] ?? 5) / 10, FLOOR[role] ?? 0), CEIL[role] ?? 1)
      def = k(id, label, Math.round(t * 100) / 10, kind ? { kind } : {})
    }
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
    if (i === 0 && list!.length > 1)
      for (const o of list!.slice(1)) if (o.step !== 1) t += this.tOf(role, o, this.values[o.id] ?? o.default) - this.tOf(role, o, o.default)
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
