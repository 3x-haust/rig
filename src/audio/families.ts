import type { CatalogPedal, Control, Voicing } from './catalog'
import type { AssetData, DSP, ParamDef, Services } from './types'
import { biquad, chain, clamp, CLIP_SPAN, dbToGain, expMap, gainNode, setParam, shaper, softSquareWave, type ClipShape } from './util'
import { shapeDecay } from './ir'
import { irGainDb } from 'rig-engine'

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

const DRIVE = new Set<Family>(['overdrive-soft', 'overdrive-transparent', 'overdrive-amp', 'distortion-hard', 'fuzz-germanium', 'fuzz-muff', 'boost'])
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
  drive2: 'gain',
  fuzz: 'gain',
  sustain: 'gain',
  distortion: 'gain',
  dist: 'gain',
  boost: 'gain',
  grunt: 'gain',
  overload: 'gain',
  gain_a: 'gain',
  level: 'level',
  volume: 'level',
  volume2: 'level',
  output: 'level',
  master: 'level',
  tone: 'tone',
  tone2: 'tone',
  color: 'tone',
  filter: 'filter',
  treble: 'treble',
  bright: 'treble',
  presence: 'treble',
  bite: 'treble',
  bass: 'bass',
  mid: 'mid',
  mids: 'mid',
  mid_boost: 'mid',
  low_mid: 'lomid',
  lomids: 'lomid',
  high_mid: 'himid',
  himids: 'himid',
  blend: 'blend',
  mix: 'mix',
  dry: 'dry',
  rate: 'rate',
  speed: 'rate',
  depth: 'depth',
  intensity: 'depth',
  width: 'depth',
  feedback: 'feedback',
  repeats: 'feedback',
  regen: 'feedback',
  resonance: 'feedback',
  time: 'time',
  delay: 'time',
  decay: 'decay',
  length: 'decay',
  predelay: 'pre',
  pre: 'pre',
  attack: 'attack',
  release: 'release',
  threshold: 'threshold',
  thr: 'threshold',
  reduction: 'threshold',
  sensitivity: 'amount',
  sens: 'amount',
  compression: 'amount',
  position: 'position',
  pos: 'position',
  manual: 'manual',
  wave: 'wave',
  waveform: 'wave',
  shape: 'wave',
  mod: 'mod',
  q: 'q',
  range: 'q',
  octave_up: 'up',
  octave_down: 'down',
  octave_down2: 'down2',
  sub_octave: 'down',
  dampen: 'tone',
  diffuse: 'decay',
  tap: 'tap',
}

export function roleOf(fam: Family, name: string, names: string[]): string {
  const n = name.toLowerCase().replace(/[\s.-]+/g, '_')
  const band = n.match(/^band_(\d+)$/)
  if (band) return `band:${band[1]}`
  let r = ALIAS[n] ?? n
  const has = (x: string) => names.some((m) => (ALIAS[m.toLowerCase()] ?? m) === x)
  if (TIME.has(fam)) {
    if (fam === 'reverb' && r === 'time') r = 'decay'
    if (r === 'level' && !has('mix') && n !== 'output') r = 'mix'
    if (r === 'blend') r = 'mix'
    if (r === 'gain' && fam !== 'octave') r = 'mix'
    if (fam === 'octave' && (r === 'level' || r === 'gain') && !has('up') && !has('down')) r = 'wet'
  }
  if (fam === 'compressor') {
    if (r === 'gain' || r === 'threshold') r = 'amount'
    if (r === 'mix') r = 'blend'
  }
  if (fam === 'noise-gate') {
    if (r === 'gain' || r === 'amount') r = 'threshold'
    if (r === 'decay') r = 'release'
  }
  if (fam === 'wah' || fam === 'volume') {
    if (r === 'gain' || r === 'amount') r = 'sens'
  }
  if (fam === 'volume' && r === 'level' && !has('position')) r = 'position'
  if (fam === 'tremolo' && r === 'level' && !has('depth')) r = 'depth'
  if (isDrive(fam) && r === 'mix') r = 'blend'
  if (fam === 'boost' && r === 'level' && !has('gain')) r = 'gain'
  if (r === 'type') r = 'mode'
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

function bandsOf(v: Voicing): number[] {
  return Array.isArray(v.bandsHz) ? (v.bandsHz as number[]) : [100, 200, 400, 800, 1600, 3200, 6400]
}

export function pedalParams(p: CatalogPedal): PedalParams {
  const fam = familyOf(p)
  const params: ParamDef[] = []
  const roles: Record<string, string> = {}
  const controls = new Map<string, Control>()
  const cs = (p.controls ?? []).filter((c) => c.param && c.type !== 'led' && c.type !== 'display' && c.param !== 'bypass' && c.param !== 'on')
  const names = cs.map((c) => c.param!)
  const used = new Set<string>()
  const range = typeof p.dsp.voicing.rangeDb === 'number' ? p.dsp.voicing.rangeDb : 15
  for (const c of cs) {
    let id = c.param!
    for (let i = 2; used.has(id); i++) id = `${c.param}_${i}`
    used.add(id)
    const role = roleOf(fam, c.param!, names)
    const label = (c.label || SHORT[c.param!] || c.param!.replace(/_/g, ' ')).toUpperCase()
    let def: ParamDef
    if (c.type === 'switch' || c.type === 'button' || c.type === 'footswitch') {
      const n = c.type === 'switch' ? Math.max(2, c.positions ?? 2) : 2
      def = { id, label, min: 0, max: n - 1, default: 0, step: 1, kind: c.type === 'switch' ? (n > 3 ? 'knob' : 'switch') : 'button', options: c.options }
      if (n > 3 && c.type === 'switch') def.default = 0
    } else if (c.type === 'slider' && (role.startsWith('band:') || (fam === 'eq-graphic' && role === 'level'))) {
      def = { id, label, min: -range, max: range, default: 0, step: 0.5, kind: 'slider', unit: 'dB' }
    } else if (c.type === 'slider') {
      def = k(id, label, ROLE_DEFAULT[role] ?? 5, { kind: 'slider' })
    } else if (c.type === 'treadle') {
      def = k(id, label, ROLE_DEFAULT[role] ?? 5, { kind: 'treadle' })
    } else {
      def = k(id, label, ROLE_DEFAULT[role] ?? 5)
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
  t(role: string, fallback: number) {
    const d = this.byRole.get(role)?.[0]
    if (!d) return fallback
    const v = this.values[d.id] ?? d.default
    return clamp((v - d.min) / (d.max - d.min || 1), 0, 1)
  }
  raw(role: string, fallback: number) {
    const d = this.byRole.get(role)?.[0]
    if (!d) return fallback
    return this.values[d.id] ?? d.default
  }
  roles() {
    return [...this.byRole.keys()]
  }
}

const num = (v: Voicing, key: string, def: number) => (typeof v[key] === 'number' ? (v[key] as number) : def)
const str = (v: Voicing, key: string) => (typeof v[key] === 'string' ? (v[key] as string) : '')

const preGain = (db: number) => dbToGain(db) / CLIP_SPAN
const lvl = (t: number) => 4 * t * t

function clipShape(fam: Family, v: Voicing): ClipShape {
  const c = str(v, 'clipping')
  if (c.includes('hard') || c.includes('mosfet') || c.includes('led')) return 'hard'
  if (c.includes('germanium')) return 'germanium'
  if (c.includes('tube')) return 'tube'
  if (c.includes('asym')) return 'asym'
  if (c.includes('soft')) return 'soft'
  if (fam === 'distortion-hard') return 'hard'
  if (fam === 'fuzz-germanium') return 'asym'
  if (fam === 'overdrive-amp') return 'tube'
  return 'soft'
}

export interface FamilyDSP extends DSP {
  update(p: Record<string, number>): void
}

function lfo(ctx: BaseAudioContext, type: OscillatorType | 'softsquare' = 'triangle', f = 1) {
  const o = ctx.createOscillator()
  if (type === 'softsquare') o.setPeriodicWave(softSquareWave(ctx as AudioContext))
  else o.type = type
  o.frequency.value = f
  o.start()
  return o
}

function absCurve() {
  const n = 2049
  const c = new Float32Array(new ArrayBuffer(n * 4))
  for (let i = 0; i < n; i++) c[i] = Math.abs((i / (n - 1)) * 2 - 1)
  return c
}

function driveFamily(ctx: BaseAudioContext, fam: Family, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const boost = fam === 'boost'
  const hp = biquad(ctx, 'highpass', num(v, 'preHighpassHz', boost ? 40 : 100), 0.6)
  const humpHz = num(v, 'midHumpHz', 0)
  const hump = biquad(ctx, 'peaking', humpHz || 1000, str(v, 'type') === 'treble-booster' ? 0.9 : 0.7, humpHz ? num(v, 'midHumpDb', 0) : 0)
  const drive = gainNode(ctx, 1)
  const sh = boost ? ctx.createWaveShaper() : shaper(ctx, clipShape(fam, v))
  if (boost) {
    const n = 4096
    const curve = new Float32Array(new ArrayBuffer(n * 4))
    for (let i = 0; i < n; i++) curve[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * 1.4) / Math.tanh(1.4)
    sh.curve = curve
    sh.oversample = '2x'
  }
  const dc = biquad(ctx, 'highpass', 18, 0.7)
  const postLp = biquad(ctx, 'lowpass', fam === 'fuzz-germanium' ? 5200 : fam === 'distortion-hard' ? 9000 : boost ? 16000 : 7000, 0.6)
  const dirty = gainNode(ctx, boost ? 1 : 0.35)
  const clean = gainNode(ctx, 0)
  const sum = gainNode(ctx)
  chain(input, hp, hump, drive, sh, dc, postLp, dirty, sum)
  input.connect(clean).connect(sum)

  let second: { g: GainNode } | null = null
  if (fam === 'fuzz-muff' || num(v, 'stages', 1) >= 2) {
    const inter = biquad(ctx, 'highpass', 120, 0.7)
    const g2 = gainNode(ctx, 14 / CLIP_SPAN)
    const sh2 = shaper(ctx, 'soft')
    const lp2 = biquad(ctx, 'lowpass', 4000, 0.6)
    dirty.disconnect()
    chain(dirty, inter, g2, sh2, lp2, sum)
    second = { g: g2 }
  }
  let octUp: GainNode | null = null
  if (v.octaveUp) {
    const rect = ctx.createWaveShaper()
    rect.curve = absCurve()
    const pre = gainNode(ctx, 0.5)
    const hpo = biquad(ctx, 'highpass', 200, 0.7)
    octUp = gainNode(ctx, 0.5)
    chain(postLp, pre, rect, hpo, octUp, sum)
  }

  const scoop = typeof v.toneHighpassHz === 'number' && typeof v.toneLowpassHz === 'number'
  const toneLp = biquad(ctx, 'lowpass', 6000, 0.5)
  const lpBranch = biquad(ctx, 'lowpass', num(v, 'toneLowpassHz', 600), 0.5)
  const hpBranch = biquad(ctx, 'highpass', num(v, 'toneHighpassHz', 1300), 0.5)
  const lpG = gainNode(ctx, 0.5)
  const hpG = gainNode(ctx, 0.5)
  const toneOut = gainNode(ctx)
  if (scoop) {
    sum.connect(lpBranch).connect(lpG).connect(toneOut)
    sum.connect(hpBranch).connect(hpG).connect(toneOut)
  } else {
    chain(sum, toneLp, toneOut)
  }
  const filt = biquad(ctx, 'lowpass', 20000, 0.6)
  const bass = biquad(ctx, 'lowshelf', num(v, 'bassShelfHz', num(v, 'lowShelfHz', 120)), 0.7, 0)
  const mid = biquad(ctx, 'peaking', 700, 0.8, 0)
  const lomid = biquad(ctx, 'peaking', 500, 0.9, 0)
  const himid = biquad(ctx, 'peaking', 1500, 0.9, 0)
  const treble = biquad(ctx, 'highshelf', num(v, 'trebleShelfHz', num(v, 'highShelfHz', 2500)), 0.7, 0)
  const level = gainNode(ctx)
  chain(toneOut, filt, bass, mid, lomid, himid, treble, level, output)

  const gMin = num(v, 'gainDbMin', boost ? 0 : 10)
  const gMax = num(v, 'gainDbMax', boost ? 20 : 40)
  const tMin = num(v, 'toneHzMin', 700)
  const tMax = num(v, 'toneHzMax', 7000)
  const fMin = num(v, 'filterLowpassHzMin', 520)
  const fMax = num(v, 'filterLowpassHzMax', 14000)
  const cleanMix = fam === 'overdrive-soft' ? 0.8 : typeof v.cleanBlend === 'number' ? (v.cleanBlend as number) : 0

  return {
    input,
    output,
    update(p) {
      R.values = p
      const g = R.t('gain', 0.5)
      const db = gMin + g * (gMax - gMin)
      if (boost) setParam(drive.gain, dbToGain(db) * 0.5, ctx)
      else setParam(drive.gain, preGain(db), ctx)
      if (second) setParam(second.g.gain, (6 + g * 14) / CLIP_SPAN, ctx)
      if (cleanMix) setParam(clean.gain, cleanMix * (1 - g * 0.7), ctx)
      if (R.has('blend')) {
        const b = R.t('blend', 1)
        setParam(clean.gain, 1 - b, ctx)
        setParam(dirty.gain, (boost ? 1 : 0.35) * b * 1.4, ctx)
      }
      if (octUp) setParam(octUp.gain, R.has('up') ? R.t('up', 0.5) : 0.5, ctx)
      const t = R.t('tone', R.has('treble') ? 0.75 : 0.5)
      if (scoop) {
        setParam(lpG.gain, 0.9 * (1 - t), ctx)
        setParam(hpG.gain, 1.25 * t, ctx)
      } else setParam(toneLp.frequency, expMap(tMin, Math.max(tMin + 1, tMax), t), ctx)
      if (fam === 'distortion-hard' && typeof v.filterLowpassHzMin === 'number' && !R.has('tone')) {
        setParam(toneLp.frequency, 16000, ctx)
      }
      setParam(filt.frequency, R.has('filter') ? expMap(fMax, fMin, R.t('filter', 0.4)) : 20000, ctx)
      setParam(bass.gain, R.has('bass') ? (R.t('bass', 0.5) - 0.5) * 24 : 0, ctx)
      setParam(mid.gain, R.has('mid') ? (R.t('mid', 0.5) - 0.5) * 20 : 0, ctx)
      setParam(lomid.gain, R.has('lomid') ? (R.t('lomid', 0.5) - 0.5) * 24 : 0, ctx)
      setParam(himid.gain, R.has('himid') ? (R.t('himid', 0.5) - 0.5) * 24 : 0, ctx)
      setParam(treble.gain, R.has('treble') ? (R.t('treble', 0.5) - 0.5) * 18 : 0, ctx)
      const lv = R.has('level') ? lvl(R.t('level', 0.5)) : 1
      setParam(level.gain, lv * (boost ? 1 : dbToGain(-6)), ctx)
    },
  }
}

function bassPreamp(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const d = driveFamily(ctx, 'overdrive-amp', { ...v, cleanBlend: 0 }, R)
  const blendView = R
  const input = gainNode(ctx)
  const clean = gainNode(ctx, 0.5)
  const wet = gainNode(ctx, 0.5)
  const output = gainNode(ctx)
  input.connect(clean).connect(output)
  input.connect(d.input)
  d.output.connect(wet).connect(output)
  return {
    input,
    output,
    update(p) {
      d.update(p)
      const b = blendView.t('blend', num(v, 'cleanBlend', 0.5))
      setParam(clean.gain, (1 - b) * 0.9, ctx)
      setParam(wet.gain, b * 1.4, ctx)
    },
  }
}

function compressor(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const comp = ctx.createDynamicsCompressor()
  comp.ratio.value = clamp(num(v, 'ratio', 8), 1, 20)
  comp.knee.value = 8
  const tone = biquad(ctx, 'highshelf', 3000, 0.7, 0)
  const make = gainNode(ctx)
  const dry = gainNode(ctx, 0)
  chain(input, comp, tone, make, output)
  input.connect(dry).connect(output)
  const thMin = num(v, 'thresholdDbMin', -50)
  const thMax = num(v, 'thresholdDbMax', -10)
  const mk = num(v, 'makeupDbMax', 18)
  const blendDefault = typeof v.blend === 'number' ? (v.blend as number) : 1
  return {
    input,
    output,
    update(p) {
      R.values = p
      const s = R.t('amount', 0.5)
      setParam(comp.threshold, thMax - s * (thMax - thMin), ctx)
      const atk = R.has('attack') ? expMap(num(v, 'attackMsMin', 1), num(v, 'attackMsMax', 50), R.t('attack', 0.5)) : num(v, 'attackMs', 5)
      setParam(comp.attack, atk / 1000, ctx)
      const rel = R.has('release') ? expMap(num(v, 'releaseMsMin', 50), num(v, 'releaseMsMax', 1000), R.t('release', 0.5)) : num(v, 'releaseMs', 250)
      setParam(comp.release, rel / 1000, ctx)
      setParam(tone.gain, R.has('tone') ? (R.t('tone', 0.5) - 0.5) * 14 : 0, ctx)
      const b = R.has('blend') ? R.t('blend', 1) : blendDefault
      const lv = R.has('level') ? lvl(R.t('level', 0.5)) : 1
      setParam(make.gain, dbToGain(s * mk * 0.75) * lv * b * dbToGain(-8), ctx)
      setParam(dry.gain, (1 - b) * lv, ctx)
    },
  }
}

function noiseGate(ctx: BaseAudioContext, svc: Services, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  let node: AudioWorkletNode | null = null
  let last: Record<string, number> = {}
  input.connect(output)
  const thr = () => num(v, 'thresholdDbMin', -80) + R.t('threshold', 0.4) * (num(v, 'thresholdDbMax', -20) - num(v, 'thresholdDbMin', -80))
  const rel = () => (R.has('release') ? expMap(0.02, 0.8, R.t('release', 0.3)) : num(v, 'releaseMs', 60) / 1000)
  const apply = () => {
    if (!node) return
    setParam(node.parameters.get('threshold')!, thr(), ctx)
    setParam(node.parameters.get('release')!, rel(), ctx)
  }
  svc.worklets.then(() => {
    R.values = last
    node = new AudioWorkletNode(ctx, 'rig-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], parameterData: { threshold: thr(), release: rel() } })
    input.disconnect()
    input.connect(node).connect(output)
    apply()
  })
  return {
    input,
    output,
    update(p) {
      last = p
      R.values = p
      apply()
    },
    dispose() {
      node?.disconnect()
    },
  }
}

function wah(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const hp = biquad(ctx, 'highpass', 120, 0.7)
  const peak = biquad(ctx, 'peaking', 700, num(v, 'q', 4.5), 16)
  const lp = biquad(ctx, 'lowpass', 2500, 3)
  const out = gainNode(ctx, 0.55)
  chain(input, hp, peak, lp, out)
  const env = str(v, 'mode') === 'envelope' || !R.has('position')
  const fMin = num(v, 'fMinHz', 380)
  const fMax = num(v, 'fMaxHz', 2200)
  let follow: GainNode | null = null
  if (env) {
    const rect = ctx.createWaveShaper()
    rect.curve = absCurve()
    const smooth = biquad(ctx, 'lowpass', 8, 0.5)
    follow = gainNode(ctx, 0)
    chain(input, rect, smooth, follow)
    follow.connect(peak.frequency)
    follow.connect(lp.frequency)
  }
  return {
    input,
    output: out,
    update(p) {
      R.values = p
      const q = R.has('q') ? num(v, 'qMin', 2) + R.t('q', 0.5) * (num(v, 'qMax', 8) - num(v, 'qMin', 2)) : num(v, 'q', 4.5)
      setParam(peak.Q, q, ctx)
      if (env && follow) {
        setParam(peak.frequency, fMin, ctx)
        setParam(lp.frequency, fMin * 1.6, ctx)
        setParam(follow.gain, (fMax - fMin) * 9 * expMap(0.2, 4, R.t('sens', R.t('position', 0.5))), ctx)
      } else {
        const f = expMap(fMax, fMin, R.t('position', 0.5))
        setParam(peak.frequency, f, ctx, 0.02)
        setParam(lp.frequency, f * 1.6, ctx, 0.02)
      }
      if (R.has('level')) setParam(out.gain, 0.55 * lvl(R.t('level', 0.5)), ctx)
    },
  }
}

function graphicEq(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const bands = bandsOf(v)
  const input = gainNode(ctx)
  const filters = bands.map((f, i) => biquad(ctx, i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking', f, 1.4, 0))
  const level = gainNode(ctx)
  chain(input, ...filters, level)
  return {
    input,
    output: level,
    update(p) {
      R.values = p
      filters.forEach((f, i) => setParam(f.gain, R.raw(`band:${bands[i]}`, 0), ctx))
      const l = R.def('level')
      setParam(level.gain, l && l.unit === 'dB' ? dbToGain(R.raw('level', 0)) : R.has('level') ? lvl(R.t('level', 0.5)) : 1, ctx)
    },
  }
}

function chorus(ctx: BaseAudioContext, fam: Family, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const out = gainNode(ctx)
  const dry = gainNode(ctx, 0.75)
  const delay = ctx.createDelay(0.06)
  const base = (fam === 'flanger' ? num(v, 'delayMsMin', 1) : num(v, 'delayMs', 8)) / 1000
  delay.delayTime.value = base
  const bbd = biquad(ctx, 'lowpass', v.bbd ? 5000 : 9000, 0.6)
  const wet = gainNode(ctx, 0.75)
  const osc = lfo(ctx, 'triangle', 1)
  const depth = gainNode(ctx, 0.002)
  const fb = gainNode(ctx, 0)
  osc.connect(depth).connect(delay.delayTime)
  input.connect(dry).connect(out)
  chain(input, delay, bbd, wet, out)
  bbd.connect(fb).connect(delay)
  const vibrato = str(v, 'type').startsWith('pitch-vibrato')
  return {
    input,
    output: out,
    update(p) {
      R.values = p
      const rate = expMap(num(v, 'rateHzMin', 0.1), num(v, 'rateHzMax', 8), R.t('rate', 0.35))
      setParam(osc.frequency, rate, ctx)
      if (fam === 'flanger') {
        const b = expMap(num(v, 'delayMsMin', 0.8), num(v, 'delayMsMax', 8), R.t('manual', 0.4)) / 1000
        setParam(delay.delayTime, b, ctx)
        setParam(depth.gain, b * 0.9 * R.t('depth', 0.6), ctx)
        setParam(fb.gain, R.t('feedback', 0.5) * 0.85, ctx)
        setParam(dry.gain, 0.65, ctx)
        setParam(wet.gain, 0.65, ctx)
      } else {
        setParam(delay.delayTime, base, ctx)
        setParam(depth.gain, (num(v, 'depthMs', 3.5) / 1000) * R.t('depth', 0.6), ctx)
        const m = vibrato ? 1 : R.has('mix') ? R.t('mix', 0.5) : 0.5
        setParam(dry.gain, vibrato ? 0 : 1 - m * 0.5, ctx)
        setParam(wet.gain, vibrato ? 1 : m * 1.5, ctx)
      }
    },
    dispose() {
      osc.stop()
    },
  }
}

function phaser(ctx: BaseAudioContext, fam: Family, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const out = gainNode(ctx)
  const dry = gainNode(ctx, 0.6)
  const wet = gainNode(ctx, 0.6)
  const osc = lfo(ctx, fam === 'vibe' && v.lampLfo ? 'sine' : 'triangle', 1)
  const center = num(v, 'centerHz', fam === 'vibe' ? 500 : 640)
  const span = gainNode(ctx, center * 0.8)
  osc.connect(span)
  const n = clamp(Math.round(num(v, 'stages', 4)), 2, 12)
  const stages = Array.from({ length: n }, (_, i) => {
    const ap = biquad(ctx, 'allpass', fam === 'vibe' ? center * (0.6 + i * 0.45) : center, fam === 'vibe' ? 0.8 : 0.5)
    span.connect(ap.frequency)
    return ap
  })
  const fb = gainNode(ctx, 0.25)
  input.connect(dry).connect(out)
  chain(input, ...stages, wet, out)
  stages[n - 1].connect(fb).connect(stages[0])
  return {
    input,
    output: out,
    update(p) {
      R.values = p
      setParam(osc.frequency, expMap(num(v, 'rateHzMin', 0.08), num(v, 'rateHzMax', 7), R.t('rate', 0.35)), ctx)
      setParam(span.gain, center * 0.9 * R.t('depth', 0.8), ctx)
      setParam(fb.gain, R.has('feedback') ? R.t('feedback', 0.3) * 0.7 : 0.25, ctx)
      const vib = fam === 'vibe' && R.raw('mode', 0) >= 1
      setParam(dry.gain, vib ? 0 : 0.6, ctx)
      setParam(wet.gain, vib ? 1 : 0.6, ctx)
    },
    dispose() {
      osc.stop()
    },
  }
}

function tremolo(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const vca = gainNode(ctx, 1)
  const tri = lfo(ctx, str(v, 'shape') === 'sine' ? 'sine' : 'triangle')
  const sq = lfo(ctx, 'softsquare')
  const triG = gainNode(ctx, 0)
  const sqG = gainNode(ctx, 0)
  const level = gainNode(ctx)
  tri.connect(triG).connect(vca.gain)
  sq.connect(sqG).connect(vca.gain)
  chain(input, vca, level)
  return {
    input,
    output: level,
    update(p) {
      R.values = p
      const d = R.t('depth', 0.6) * 0.5
      const wv = R.has('wave') ? R.t('wave', 0) : 0
      const f = expMap(num(v, 'rateHzMin', 1), num(v, 'rateHzMax', 12), R.t('rate', 0.5))
      setParam(tri.frequency, f, ctx)
      setParam(sq.frequency, f, ctx)
      setParam(vca.gain, 1 - d, ctx)
      setParam(triG.gain, d * (1 - wv), ctx)
      setParam(sqG.gain, d * wv * 0.85, ctx)
      setParam(level.gain, R.has('level') && R.def('level') ? lvl(R.t('level', 0.5)) : 1, ctx)
    },
    dispose() {
      tri.stop()
      sq.stop()
    },
  }
}

function delay(ctx: BaseAudioContext, fam: Family, v: Voicing, R: RoleView): FamilyDSP {
  const wobble = num(v, 'timeMsMax', 1000) <= 0
  const tMin = Math.max(1, num(v, 'timeMsMin', 20))
  const tMax = wobble ? 12 : Math.max(tMin + 10, Math.min(num(v, 'timeMsMax', 1000), 2500))
  const input = gainNode(ctx)
  const out = gainNode(ctx)
  const dryG = gainNode(ctx, wobble ? 0 : 1)
  input.connect(dryG).connect(out)
  const d = ctx.createDelay(tMax / 1000 + 0.05)
  const fb = gainNode(ctx, 0.3)
  const wet = gainNode(ctx, 0.4)
  const analog = fam !== 'delay-digital'
  const lp = biquad(ctx, 'lowpass', analog ? num(v, 'repeatsLowpassHz', 2600) : 11000, 0.6)
  const hp = biquad(ctx, 'highpass', analog ? 140 : 60, 0.6)
  chain(input, d, lp, hp, wet, out)
  if (analog) {
    const pre = gainNode(ctx, 1.6 / CLIP_SPAN)
    const sat = shaper(ctx, 'soft')
    const post = gainNode(ctx, 0.62)
    chain(hp, pre, sat, post, fb, d)
  } else chain(hp, fb, d)
  const osc = lfo(ctx, 'sine', fam === 'delay-tape' ? 1.3 : 0.9)
  const flutter = lfo(ctx, 'sine', 7.5)
  const depth = gainNode(ctx, 0)
  const fDepth = gainNode(ctx, 0)
  osc.connect(depth).connect(d.delayTime)
  flutter.connect(fDepth).connect(d.delayTime)
  const wow = fam === 'delay-tape' ? num(v, 'wowFlutter', 0.4) : 0
  return {
    input,
    output: out,
    update(p) {
      R.values = p
      const def = R.def('time')
      const mode = R.def('mode')
      const opt = mode?.options?.[Math.round(R.raw('mode', 0))] ?? ''
      const range = opt.match(/(\d+)\s*ms/i)
      const hi = range ? Number(range[1]) : tMax
      const ms = wobble ? 7 : def && def.unit === 'ms' ? R.raw('time', 400) : expMap(range ? hi / 4 : tMin, hi, R.t('time', 0.5))
      setParam(d.delayTime, clamp(ms, 1, tMax) / 1000, ctx, 0.06)
      setParam(fb.gain, wobble ? 0 : R.t('feedback', 0.4) * (analog ? 0.98 : 0.92), ctx)
      setParam(wet.gain, wobble ? 1 / 0.62 : R.t('mix', 0.4) * (analog ? 1.1 : 0.9), ctx)
      if (R.has('tone')) setParam(lp.frequency, expMap(1500, analog ? 6000 : 14000, R.t('tone', 0.5)), ctx)
      const modOn = R.has('mod') ? R.t('mod', 0) > 0 : false
      setParam(depth.gain, (wow ? wow * (wobble ? 0.0015 : 0.003) * (R.has('depth') ? R.t('depth', 0.5) * 2 : 1) : 0) + (modOn ? 0.0012 * (R.def('mod')?.kind === 'knob' ? R.t('mod', 0) * 2 : 1) : 0), ctx)
      setParam(fDepth.gain, wow * 0.0004, ctx)
    },
    dispose() {
      osc.stop()
      flutter.stop()
    },
  }
}

export function reverbIrFor(v: Voicing, p?: CatalogPedal, option?: string): string {
  const o = (option ?? '').toLowerCase()
  if (o.includes('spring')) return 'builtin:ir:spring'
  if (o.includes('plate')) return 'builtin:ir:plate'
  if (o.includes('room')) return 'lib:ir-voxengo-nice-drum-room'
  if (/shimmer|cloud|bloom|swell|star|chorale|flerb|modul/.test(o)) return 'lib:ir-voxengo-on-a-star'
  if (o.includes('hall') || o.includes('dynamic')) return 'lib:ir-voxengo-large-wide-echo-hall'
  const type = str(v, 'type')
  const name = `${p?.name ?? ''}`.toLowerCase()
  if (type === 'spring' || name.includes('spring')) return 'builtin:ir:spring'
  if (type === 'plate' || name.includes('plate')) return 'builtin:ir:plate'
  if (type === 'room' || name.includes('room')) return 'lib:ir-voxengo-nice-drum-room'
  if (/shimmer|space|cloud|sky|ambient|star/.test(name)) return 'lib:ir-voxengo-on-a-star'
  return 'lib:ir-voxengo-large-wide-echo-hall'
}

function reverb(ctx: BaseAudioContext, svc: Services, v: Voicing, R: RoleView, irId: string): FamilyDSP {
  const input = gainNode(ctx)
  const out = gainNode(ctx)
  const dry = gainNode(ctx)
  const pre = ctx.createDelay(0.25)
  const conv = ctx.createConvolver()
  conv.normalize = false
  const g = gainNode(ctx, 1)
  const tone = biquad(ctx, 'lowpass', 6000, 0.6)
  const hp = biquad(ctx, 'highpass', 120, 0.6)
  const wet = gainNode(ctx, 0.3)
  input.connect(dry).connect(out)
  chain(input, pre, conv, g, hp, tone, wet, out)
  let source: AudioBuffer | null = null
  let shaped = -1
  let baseGain = 1
  let own = true
  const sMin = num(v, 'decaySMin', 0.5)
  const sMax = num(v, 'decaySMax', 8)
  const reshape = () => {
    if (!source) return
    const want = expMap(sMin, sMax, R.t('decay', 0.5))
    const frac = clamp(want / Math.max(0.2, source.duration), 0.15, 1)
    const key = Math.round(frac * 40)
    if (key === shaped) return
    shaped = key
    conv.buffer = shapeDecay(ctx, source, frac)
  }
  const setSource = (b: AudioBuffer) => {
    source = b
    baseGain = dbToGain(irGainDb(b))
    shaped = -1
    reshape()
  }
  let current = irId
  const follow = () => {
    const mode = R.def('mode')
    if (!own || !mode?.options?.length) return
    const want = reverbIrFor(v, undefined, mode.options[Math.round(R.raw('mode', 0))])
    if (want === current) return
    current = want
    svc
      .ir(want)
      .then((b) => {
        if (!own || current !== want) return
        setSource(b)
        dsp.update(R.values)
      })
      .catch(() => undefined)
  }
  const dsp: FamilyDSP = {
    input,
    output: out,
    update(p) {
      R.values = p
      const m = R.t('mix', 0.3)
      setParam(dry.gain, 1 - m * 0.35, ctx)
      setParam(wet.gain, m * 1.4 * baseGain, ctx)
      setParam(tone.frequency, expMap(1500, 14000, R.t('tone', 0.6)), ctx)
      setParam(pre.delayTime, R.t('pre', 0.1) * 0.2, ctx)
      reshape()
      follow()
    },
    async setAsset(a: AssetData | null, p) {
      if (a && a.kind === 'ir') {
        own = false
        setSource(a.buffer)
        dsp.update(p)
        return { seconds: a.buffer.duration, format: 'ir' }
      }
      own = true
      const b = await svc.ir(current)
      if (!own) return
      setSource(b)
      dsp.update(p)
    },
  }
  svc
    .ir(current)
    .then((b) => {
      if (!own || source) return
      setSource(b)
      dsp.update(R.values)
    })
    .catch(() => undefined)
  return dsp
}

function pitchShifter(ctx: BaseAudioContext) {
  const win = 0.06
  const f = 1 / win
  const len = Math.round(ctx.sampleRate * win)
  const ramp = ctx.createBuffer(1, len, ctx.sampleRate)
  const env = ctx.createBuffer(1, len, ctx.sampleRate)
  const r = ramp.getChannelData(0)
  const e = env.getChannelData(0)
  for (let i = 0; i < len; i++) {
    r[i] = i / len
    e[i] = Math.sin((Math.PI * i) / len)
  }
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const depths: GainNode[] = []
  const srcs: AudioBufferSourceNode[] = []
  const t0 = ctx.currentTime + 0.02
  for (const off of [0, win / 2]) {
    const d = ctx.createDelay(0.3)
    d.delayTime.value = 0.1
    const depth = gainNode(ctx, 0)
    const vca = gainNode(ctx, 0)
    const rs = ctx.createBufferSource()
    rs.buffer = ramp
    rs.loop = true
    const es = ctx.createBufferSource()
    es.buffer = env
    es.loop = true
    rs.connect(depth).connect(d.delayTime)
    es.connect(vca.gain)
    input.connect(d).connect(vca).connect(output)
    rs.start(t0, off)
    es.start(t0, off)
    depths.push(depth)
    srcs.push(rs, es)
  }
  return {
    input,
    output,
    set(semis: number) {
      const ratio = Math.pow(2, semis / 12)
      const depth = (1 - ratio) / f
      for (const g of depths) setParam(g.gain, depth, ctx, 0.03)
    },
    stop() {
      srcs.forEach((s) => s.stop())
    },
  }
}

function octave(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const out = gainNode(ctx)
  const dry = gainNode(ctx, 1)
  input.connect(dry).connect(out)
  const voices = Array.isArray(v.voices) ? (v.voices as number[]) : str(v, 'mode') === 'pitch-shift' ? [12] : [-12]
  const shifters = voices.slice(0, 3).map((semi) => {
    const s = pitchShifter(ctx)
    s.set(semi)
    const lp = biquad(ctx, 'lowpass', semi < 0 ? 2500 : 9000, 0.7)
    const g = gainNode(ctx, 0.6)
    chain(input, s.input)
    chain(s.output, lp, g, out)
    return { s, g, semi }
  })
  const pitchMode = str(v, 'mode') === 'pitch-shift' && typeof v.semitonesMin === 'number'
  return {
    input,
    output: out,
    update(p) {
      R.values = p
      const dryT = R.has('dry') ? R.t('dry', 0.8) : pitchMode ? 0 : 0.8
      setParam(dry.gain, dryT, ctx)
      shifters.forEach(({ s, g, semi }, i) => {
        let w = R.has('wet') ? R.t('wet', 0.6) : 0.6
        if (semi > 0 && R.has('up')) w = R.t('up', 0.5)
        if (semi < 0 && R.has('down')) w = i > 0 && R.has('down2') ? R.t('down2', 0) : R.t('down', 0.6)
        setParam(g.gain, w * 1.1, ctx)
        if (pitchMode) {
          const lo = num(v, 'semitonesMin', -12)
          const hi = num(v, 'semitonesMax', 12)
          s.set(lo + (hi - lo) * R.t('position', 1))
        }
      })
    },
    dispose() {
      shifters.forEach((x) => x.s.stop())
    },
  }
}

function volume(ctx: BaseAudioContext, R: RoleView): FamilyDSP {
  const g = gainNode(ctx)
  return {
    input: g,
    output: g,
    update(p) {
      R.values = p
      const t = R.t('position', 0.8)
      setParam(g.gain, t * t * 1.6, ctx)
    },
  }
}

function thru(ctx: BaseAudioContext, R: RoleView): FamilyDSP {
  const g = gainNode(ctx)
  return {
    input: g,
    output: g,
    update(p) {
      R.values = p
      setParam(g.gain, R.has('level') ? lvl(R.t('level', 0.5)) : 1, ctx)
    },
  }
}

export function buildFamily(ctx: BaseAudioContext, svc: Services, p: CatalogPedal, R: RoleView): FamilyDSP {
  const fam = familyOf(p)
  const v = p.dsp.voicing
  if (DRIVE.has(fam)) return driveFamily(ctx, fam, v, R)
  switch (fam) {
    case 'bass-preamp':
      return bassPreamp(ctx, v, R)
    case 'compressor':
      return compressor(ctx, v, R)
    case 'noise-gate':
      return noiseGate(ctx, svc, v, R)
    case 'wah':
      return wah(ctx, v, R)
    case 'eq-graphic':
      return graphicEq(ctx, v, R)
    case 'chorus':
    case 'flanger':
      return chorus(ctx, fam, v, R)
    case 'phaser':
    case 'vibe':
      return str(v, 'type').startsWith('pitch-vibrato') ? chorus(ctx, 'chorus', v, R) : phaser(ctx, fam, v, R)
    case 'tremolo':
      return tremolo(ctx, v, R)
    case 'delay-digital':
    case 'delay-analog':
    case 'delay-tape':
      return delay(ctx, fam, v, R)
    case 'reverb':
      return reverb(ctx, svc, v, R, reverbIrFor(v, p))
    case 'octave':
      return octave(ctx, v, R)
    case 'volume':
      return volume(ctx, R)
    default:
      return thru(ctx, R)
  }
}

export const CAL_TARGET = (fam: Family) =>
  isDrive(fam) ? 4 : fam === 'compressor' ? 2 : fam === 'volume' || fam === 'wah' || fam === 'noise-gate' ? 0 : 0.5
