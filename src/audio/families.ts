import type { CatalogPedal, Voicing } from './catalog'
import type { AssetData, DSP, Services } from './types'
import { biquad, chain, clamp, CLIP_SPAN, clipNode, compressor as compNode, dbToGain, expMap, gainNode, setParam, shaper, softSquareWave, type ClipShape } from './util'
import { levelTaper, taper } from './taper'
import { optionEffect } from './options'
import { shapeDecay } from './ir'
import { irGainDb } from 'rig-engine'
import { DRIVE, RoleView, bandsOf, familyOf, isDrive, pedalParams, roleOf, type Family } from '../engine/roles'

export * from '../engine/roles'

const num = (v: Voicing, key: string, def: number) => (typeof v[key] === 'number' ? (v[key] as number) : def)
const str = (v: Voicing, key: string) => (typeof v[key] === 'string' ? (v[key] as string) : '')

const preGain = (lin: number) => lin / CLIP_SPAN

export const rcSweep = (fLo: number, fHi: number, t: number) => fHi / (1 + (fHi / fLo - 1) * clamp(t, 0, 1))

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
  native: Map<string, 'native' | 'shared'>
}

const natives = (list: string[], shared: string[] = []) => new Map<string, 'native' | 'shared'>([...list.map((r) => [r, 'native'] as const), ...shared.map((r) => [r, 'shared'] as const)])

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

function clipFromOptions(R: RoleView): ClipShape | null {
  for (const r of R.roles()) {
    const d = R.def(r)
    if (!d || d.step !== 1) continue
    const i = Math.round(R.raw(r, 0))
    const o = d.options?.[i]
    if (o) {
      const e = optionEffect(r, o)
      if (e?.clip) return e.clip === 'hard' ? 'hard' : 'asym'
    } else if (r === 'clip') {
      const n = d.max - d.min + 1
      const u = n > 1 ? i / (n - 1) : 0
      return u > 0.66 ? 'hard' : u > 0.33 ? 'asym' : null
    }
  }
  return null
}

let boostTable: Float32Array<ArrayBuffer> | null = null
function boostCurve() {
  if (boostTable) return boostTable
  const n = 4096
  const curve = new Float32Array(new ArrayBuffer(n * 4))
  for (let i = 0; i < n; i++) curve[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * 1.4) / Math.tanh(1.4)
  return (boostTable = curve)
}

function driveFamily(ctx: BaseAudioContext, fam: Family, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const boost = fam === 'boost'
  const hp = biquad(ctx, 'highpass', num(v, 'preHighpassHz', boost ? 40 : 100), 0.6)
  const humpHz = num(v, 'midHumpHz', 0)
  const hump = biquad(ctx, 'peaking', humpHz || 1000, str(v, 'type') === 'treble-booster' ? 0.9 : 0.7, humpHz ? num(v, 'midHumpDb', 0) : 0)
  const drive = gainNode(ctx, 1)
  const baseShape = clipShape(fam, v)
  const sh = boost ? clipNode(ctx, boostCurve(), 'boost') : shaper(ctx, baseShape)
  const stops: (() => void)[] = []
  let bias: GainNode | null = null
  if (R.has('bias')) {
    const c = ctx.createConstantSource()
    c.start()
    stops.push(() => c.stop())
    bias = gainNode(ctx, 0)
    c.connect(bias).connect(sh)
  }
  const dc = biquad(ctx, 'highpass', 18, 0.7)
  const postLp = biquad(ctx, 'lowpass', fam === 'fuzz-germanium' ? 5200 : fam === 'distortion-hard' ? 9000 : boost ? 16000 : 7000, 0.6)
  const dirty = gainNode(ctx, boost ? 1 : 0.35)
  const clean = gainNode(ctx, 0)
  const sum = gainNode(ctx)
  chain(input, hp, hump, drive, sh, dc, postLp, dirty, sum)
  chain(input, clean, sum)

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
  const flat = gainNode(ctx, 0)
  const toneOut = gainNode(ctx)
  if (scoop) {
    sum.connect(lpBranch).connect(lpG).connect(toneOut)
    sum.connect(hpBranch).connect(hpG).connect(toneOut)
    sum.connect(flat).connect(toneOut)
  } else {
    chain(sum, toneLp, toneOut)
  }
  const filt = biquad(ctx, 'lowpass', 20000, 0.6)
  const level = gainNode(ctx)
  chain(toneOut, filt, level, output)

  const gMin = dbToGain(num(v, 'gainDbMin', boost ? 0 : 10))
  const gMax = dbToGain(num(v, 'gainDbMax', boost ? 20 : 40))
  const tMin = num(v, 'toneHzMin', 700)
  const tMax = num(v, 'toneHzMax', 7000)
  const fMin = num(v, 'filterLowpassHzMin', 520)
  const fMax = num(v, 'filterLowpassHzMax', 14000)
  const cleanMix = fam === 'overdrive-soft' ? 0.8 : typeof v.cleanBlend === 'number' ? (v.cleanBlend as number) : 0
  const nat = ['gain', 'gain_b', 'gain_select', 'tone', 'tone_bypass', 'filter', 'blend', 'bias', 'clip', 'level']
  if (octUp) nat.push('up')
  let shape: ClipShape | null = null

  return {
    input,
    output,
    native: natives(nat),
    update(p) {
      R.values = p
      const g = R.on('gain_select', false) && R.has('gain_b') ? R.t('gain_b', 0.5) : R.t('gain', 0.5)
      const lin = gMin + (gMax - gMin) * taper(g, 'A')
      if (boost) setParam(drive.gain, lin * 0.5, ctx)
      else setParam(drive.gain, preGain(lin), ctx)
      if (!boost) {
        const want = clipFromOptions(R) ?? baseShape
        if (want !== shape) {
          shape = want
          sh.setCurve(want)
        }
      }
      if (bias) setParam(bias.gain, (R.t('bias', 0.5) - 0.5) * 0.05, ctx)
      if (second) setParam(second.g.gain, (6 + taper(g, 'A') * 14) / CLIP_SPAN, ctx)
      if (cleanMix) setParam(clean.gain, cleanMix * (1 - taper(g, 'A') * 0.7), ctx)
      if (R.has('blend')) {
        const b = R.t('blend', 1)
        setParam(clean.gain, Math.cos((b * Math.PI) / 2), ctx)
        setParam(dirty.gain, (boost ? 1 : 0.35) * Math.sin((b * Math.PI) / 2) * 1.4, ctx)
      } else if (fam !== 'bass-preamp' && typeof v.cleanBlend === 'number' && !cleanMix) setParam(clean.gain, 0, ctx)
      if (octUp) setParam(octUp.gain, R.has('up') ? R.t('up', 0.5) : 0.5, ctx)
      const t = R.t('tone', R.has('treble') ? 0.75 : 0.5)
      const tb = R.on('tone_bypass', false)
      if (scoop) {
        setParam(lpG.gain, tb ? 0 : 0.9 * (1 - t), ctx)
        setParam(hpG.gain, tb ? 0 : 1.25 * t, ctx)
        setParam(flat.gain, tb ? 0.8 : 0, ctx)
      } else setParam(toneLp.frequency, rcSweep(tMin, Math.max(tMin + 1, tMax), t), ctx)
      if (fam === 'distortion-hard' && typeof v.filterLowpassHzMin === 'number' && !R.has('tone')) setParam(toneLp.frequency, 16000, ctx)
      setParam(filt.frequency, R.has('filter') ? rcSweep(fMin, fMax, 1 - R.t('filter', 0.4)) : 20000, ctx)
      const lv = R.has('level') ? levelTaper(R.t('level', 0.5)) : 1
      setParam(level.gain, lv * (boost ? 1 : dbToGain(-6)), ctx)
    },
    dispose() {
      stops.forEach((f) => f())
    },
  }
}

function bassPreamp(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const d = driveFamily(ctx, 'overdrive-amp', { ...v, preHighpassHz: num(v, 'preHighpassHz', 30) }, R)
  if (R.has('blend')) return d
  const input = gainNode(ctx)
  const clean = gainNode(ctx, 0.5)
  const wet = gainNode(ctx, 0.5)
  const output = gainNode(ctx)
  chain(input, clean, output)
  input.connect(d.input)
  d.output.connect(wet).connect(output)
  const b = num(v, 'cleanBlend', 0.5)
  return {
    input,
    output,
    native: d.native,
    update(p) {
      d.update(p)
      setParam(clean.gain, Math.cos((b * Math.PI) / 2), ctx)
      setParam(wet.gain, Math.sin((b * Math.PI) / 2) * 1.4, ctx)
    },
    dispose: d.dispose,
  }
}

function compressor(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const inG = gainNode(ctx)
  const comp = compNode(ctx)
  comp.ratio.value = clamp(num(v, 'ratio', 8), 1, 20)
  comp.knee.value = str(v, 'type').includes('1176') ? 2 : 8
  const tone = biquad(ctx, 'highshelf', 3000, 0.7, 0)
  const make = gainNode(ctx)
  const dry = gainNode(ctx, 0)
  const split = R.has('hpf')
  const hp = biquad(ctx, 'highpass', 20, 0.5)
  const lp = biquad(ctx, 'lowpass', 20, 0.5)
  const low = gainNode(ctx, split ? -1 : 0)
  if (split) {
    chain(input, inG, hp, comp, tone, make, output)
    chain(inG, lp, low, make)
  } else chain(input, inG, comp, tone, make, output)
  chain(input, dry, output)
  const thMin = num(v, 'thresholdDbMin', -50)
  const thMax = num(v, 'thresholdDbMax', -10)
  const blendDefault = typeof v.blend === 'number' ? (v.blend as number) : 1
  const fet = str(v, 'type').includes('1176') || (R.has('input') && R.has('ratio'))
  const ratioDef = R.def('ratio')
  return {
    input,
    output,
    native: natives(['amount', 'input', 'threshold', 'ratio', 'attack', 'release', 'attack_release', 'blend', 'dry', 'level', 'tone', 'hpf']),
    update(p) {
      R.values = p
      if (split) {
        const f = expMap(20, 400, R.t('hpf', 0))
        setParam(hp.frequency, f, ctx)
        setParam(lp.frequency, f, ctx)
      }
      let thr: number
      let inDb = 0
      if (R.has('amount')) thr = thMax - R.t('amount', 0.5) * (thMax - thMin)
      else if (R.has('threshold')) thr = thMin + R.t('threshold', 0.5) * (thMax - thMin)
      else thr = fet ? -24 : (thMin + thMax) / 2
      if (R.has('input')) inDb = -12 + taper(R.t('input', 0.5), 'A') * 36
      setParam(inG.gain, dbToGain(inDb), ctx)
      setParam(comp.threshold, thr, ctx)
      let ratio = clamp(num(v, 'ratio', 8), 1, 20)
      if (ratioDef) {
        const opt = R.option('ratio')
        const m = opt.match(/(\d+)/)
        ratio = m ? Number(m[1]) : ratioDef.step === 1 ? [4, 8, 12, 20][Math.round(R.raw('ratio', 0))] ?? 4 : expMap(fet ? 4 : 1.5, 20, R.t('ratio', 0.5))
      }
      setParam(comp.ratio, clamp(ratio, 1, 20), ctx)
      const ar = R.has('attack_release') ? R.t('attack_release', 0.5) : null
      const at = R.has('attack') ? R.t('attack', 0.5) : ar
      const rt = R.has('release') ? R.t('release', 0.5) : ar
      const aMin = num(v, 'attackMsMin', fet ? 0.02 : 1)
      const aMax = num(v, 'attackMsMax', fet ? 0.8 : 50)
      const rMin = num(v, 'releaseMsMin', 50)
      const rMax = num(v, 'releaseMsMax', fet ? 1100 : 1000)
      const combined = ar !== null && !R.has('attack') && !R.has('release')
      const atk = combined ? expMap(1.6, 5.1, ar) : at !== null ? (fet ? expMap(aMax, aMin, at) : expMap(aMin, aMax, at)) : num(v, 'attackMs', 5)
      const rel = combined ? expMap(880, 73, ar) : rt !== null ? (fet ? expMap(rMax, rMin, rt) : expMap(rMin, rMax, rt)) : num(v, 'releaseMs', 250)
      setParam(comp.attack, atk / 1000, ctx)
      setParam(comp.release, rel / 1000, ctx)
      setParam(tone.gain, R.has('tone') ? (R.t('tone', 0.5) - 0.5) * 14 : 0, ctx)
      const b = R.has('blend') ? R.t('blend', 1) : blendDefault
      const lv = R.has('level') ? levelTaper(R.t('level', 0.5)) : 1
      const auto = fet ? 0 : -thr * (1 - 1 / ratio) * 0.55
      setParam(make.gain, dbToGain(auto - 4) * lv * Math.sin((b * Math.PI) / 2), ctx)
      const d = (R.has('dry') ? dbToGain(9) * taper(R.t('dry', 0), 'A', 0.18) : 0) + Math.cos((b * Math.PI) / 2) * (R.has('blend') ? lv : 1)
      setParam(dry.gain, d, ctx)
    },
  }
}

function noiseGate(ctx: BaseAudioContext, svc: Services, v: Voicing, R: RoleView): FamilyDSP {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  let node: AudioWorkletNode | null = null
  let last: Record<string, number> = {}
  input.connect(output)
  const thr = () => num(v, 'thresholdDbMin', -80) + R.t('threshold', 0.4) * (num(v, 'thresholdDbMax', -20) - num(v, 'thresholdDbMin', -80)) + (R.on('range', false) ? 15 : 0)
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
    native: natives(['threshold', 'release', 'range']),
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
  let smooth: BiquadFilterNode | null = null
  if (env) {
    const rect = ctx.createWaveShaper()
    rect.curve = absCurve()
    smooth = biquad(ctx, 'lowpass', 8, 0.5)
    follow = gainNode(ctx, 0)
    chain(input, rect, smooth, follow)
    follow.connect(peak.frequency)
    follow.connect(lp.frequency)
  }
  const modeDef = R.def('mode')
  const filterMode = Boolean(modeDef?.options?.some((o) => /^(hp|bp|lp)$/i.test(o)))
  const nat = ['position', 'q', 'sens', 'wet', 'range', 'decay', 'attack']
  if (filterMode) nat.push('mode')
  return {
    input,
    output: out,
    native: natives(nat),
    update(p) {
      R.values = p
      const q = R.has('q') ? num(v, 'qMin', 2) + R.t('q', 0.5) * (num(v, 'qMax', 8) - num(v, 'qMin', 2)) : num(v, 'q', 4.5)
      const span = R.has('range') ? expMap(0.6, 1.6, R.t('range', 0.5)) : 1
      const lo = fMin / span
      const hi = fMax * span
      if (filterMode) {
        const m = R.option('mode').toLowerCase()
        peak.type = m === 'lp' ? 'lowpass' : m === 'hp' ? 'highpass' : 'bandpass'
        setParam(peak.Q, q * 0.8, ctx)
        setParam(lp.frequency, 18000, ctx)
      } else setParam(peak.Q, q, ctx)
      if (env && follow && smooth) {
        const f = R.has('decay') ? expMap(30, 2.5, R.t('decay', 0.5)) : R.has('attack') ? expMap(30, 3, R.t('attack', 0.5)) : 8
        setParam(smooth.frequency, f, ctx)
        setParam(peak.frequency, lo, ctx)
        if (!filterMode) setParam(lp.frequency, lo * 1.6, ctx)
        setParam(follow.gain, (hi - lo) * 9 * expMap(0.2, 4, R.t('sens', R.t('position', 0.5))), ctx)
      } else {
        const f = expMap(hi, lo, R.t('position', 0.5))
        setParam(peak.frequency, f, ctx, 0.02)
        if (!filterMode) setParam(lp.frequency, f * 1.6, ctx, 0.02)
      }
      setParam(out.gain, 0.55 * (R.has('wet') ? levelTaper(R.t('wet', 0.5)) : 1), ctx)
    },
  }
}

function graphicEq(ctx: BaseAudioContext, v: Voicing, R: RoleView): FamilyDSP {
  const fromRoles = R.roles()
    .filter((r) => r.startsWith('band:'))
    .map((r) => Number(r.slice(5)))
  const bands = fromRoles.length ? fromRoles : bandsOf(v)
  const input = gainNode(ctx)
  const pre = gainNode(ctx)
  const filters = bands.map((f, i) => biquad(ctx, i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking', f, 1.4, 0))
  const level = gainNode(ctx)
  chain(input, pre, ...filters, level)
  return {
    input,
    output: level,
    native: natives(['level', 'gain', ...bands.map((b) => `band:${b}`)]),
    update(p) {
      R.values = p
      filters.forEach((f, i) => setParam(f.gain, R.raw(`band:${bands[i]}`, 0), ctx))
      const l = R.def('level')
      setParam(level.gain, l && l.unit === 'dB' ? dbToGain(R.raw('level', 0)) : R.has('level') ? levelTaper(R.t('level', 0.5)) : 1, ctx)
      const gd = R.def('gain')
      setParam(pre.gain, gd && gd.unit === 'dB' ? dbToGain(R.raw('gain', 0)) : 1, ctx)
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
  const vibratoVoicing = str(v, 'type').startsWith('pitch-vibrato')
  const vibOpt = () => ['mode', 'type', 'voice'].some((r) => /vib/i.test(R.option(r)))
  return {
    input,
    output: out,
    native: natives(['rate', 'depth', 'mix', 'wet', 'dry', 'manual', 'feedback', 'freeze', 'half', 'wave'], ['mode', 'type']),
    update(p) {
      R.values = p
      let rate = expMap(num(v, 'rateHzMin', 0.1), num(v, 'rateHzMax', 8), R.t('rate', 0.35))
      if (R.on('half', false)) rate /= 2
      if (R.on('freeze', false)) rate = 0.0001
      setParam(osc.frequency, rate, ctx)
      if (R.has('wave')) osc.type = R.t('wave', 0) >= 0.5 ? 'sine' : 'triangle'
      const vibrato = vibratoVoicing || vibOpt()
      if (fam === 'flanger') {
        const b = expMap(num(v, 'delayMsMin', 0.8), num(v, 'delayMsMax', 8), R.t('manual', 0.4)) / 1000
        setParam(delay.delayTime, b, ctx)
        setParam(depth.gain, b * 0.9 * R.t('depth', 0.6) * (R.on('freeze', false) ? 0 : 1), ctx)
        setParam(fb.gain, R.t('feedback', 0.5) * 0.85, ctx)
        setParam(dry.gain, 0.65, ctx)
        setParam(wet.gain, 0.65, ctx)
      } else {
        const b = R.has('manual') ? expMap(3, 25, R.t('manual', 0.3)) / 1000 : base
        setParam(delay.delayTime, b, ctx)
        setParam(depth.gain, (num(v, 'depthMs', 3.5) / 1000) * R.t('depth', 0.6), ctx)
        setParam(fb.gain, R.has('feedback') ? R.t('feedback', 0) * 0.6 : 0, ctx)
        const m = vibrato ? 1 : R.has('mix') ? R.t('mix', 0.5) : 0.5
        const d = R.has('dry') ? levelTaper(R.t('dry', 0.8)) * 0.8 : vibrato ? 0 : 1 - m * 0.5
        setParam(dry.gain, d, ctx)
        setParam(wet.gain, (vibrato ? 1 : m * 1.5) * (R.has('wet') ? levelTaper(R.t('wet', 0.5)) : 1), ctx)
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
  const modeDef = R.def('mode')
  const stageOpts = (modeDef?.options ?? []).map((o) => (/^\d+$/.test(o.trim()) ? Number(o) : 0))
  const maxN = clamp(Math.max(Math.round(num(v, 'stages', 4)), ...stageOpts), 2, 12)
  const stages = Array.from({ length: maxN }, (_, i) => {
    const ap = biquad(ctx, 'allpass', fam === 'vibe' ? center * (0.6 + i * 0.45) : center, fam === 'vibe' ? 0.8 : 0.5)
    span.connect(ap.frequency)
    return ap
  })
  chain(input, ...stages)
  const taps = new Map<number, GainNode>()
  for (const n of new Set([Math.min(maxN, clamp(Math.round(num(v, 'stages', 4)), 2, 12)), ...stageOpts.filter(Boolean)])) {
    const g = gainNode(ctx, 0)
    stages[n - 1].connect(g).connect(wet)
    taps.set(n, g)
  }
  const fb = gainNode(ctx, 0.25)
  const fbSum = gainNode(ctx)
  for (const g of taps.values()) g.connect(fbSum)
  fbSum.connect(fb).connect(stages[0])
  input.connect(dry).connect(out)
  wet.connect(out)
  const defN = clamp(Math.round(num(v, 'stages', 4)), 2, 12)
  return {
    input,
    output: out,
    native: natives(['rate', 'depth', 'feedback', 'mix', 'script', 'half'], stageOpts.some(Boolean) || fam === 'vibe' ? ['mode', 'voice'] : []),
    update(p) {
      R.values = p
      let rate = expMap(num(v, 'rateHzMin', 0.08), num(v, 'rateHzMax', 7), R.t('rate', 0.35))
      if (R.on('half', false)) rate /= 2
      setParam(osc.frequency, rate, ctx)
      setParam(span.gain, center * 0.9 * R.t('depth', 0.8), ctx)
      let f = R.has('feedback') ? R.t('feedback', 0.3) * 0.7 : 0.25
      if (R.on('script', false)) f *= 0.35
      setParam(fb.gain, f, ctx)
      const opt = R.option('mode')
      const want = /^\d+$/.test(opt.trim()) ? Number(opt) : defN
      for (const [n, g] of taps) setParam(g.gain, n === want || (!taps.has(want) && n === defN) ? 1 : 0, ctx)
      const vib = fam === 'vibe' && (/vib/i.test(opt) || /vib/i.test(R.option('voice')) || (R.def('mode')?.kind === 'button' && R.raw('mode', 0) >= 1))
      const m = R.has('mix') ? R.t('mix', 0.5) : 0.5
      setParam(dry.gain, vib ? 0 : 1.2 * (1 - m), ctx)
      setParam(wet.gain, vib ? 1 : 1.2 * m, ctx)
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
    native: natives(['rate', 'depth', 'wave', 'half']),
    update(p) {
      R.values = p
      const d = R.t('depth', 0.6) * 0.5
      const wd = R.def('wave')
      const wv = R.has('wave') ? (wd?.kind === 'button' ? 1 - R.t('wave', 0) : R.t('wave', 0)) : 0
      let f = expMap(num(v, 'rateHzMin', 1), num(v, 'rateHzMax', 12), R.t('rate', 0.5))
      if (R.on('half', false)) f /= 2
      setParam(tri.frequency, f, ctx)
      setParam(sq.frequency, f, ctx)
      setParam(vca.gain, 1 - d, ctx)
      setParam(triG.gain, d * (1 - wv), ctx)
      setParam(sqG.gain, d * wv * 0.85, ctx)
      setParam(level.gain, 1, ctx)
    },
    dispose() {
      tri.stop()
      sq.stop()
    },
  }
}

const SUBDIV: [RegExp, number][] = [
  [/dot|♪\./, 0.75],
  [/trip|3/, 2 / 3],
  [/\+/, 1.75],
]

function delay(ctx: BaseAudioContext, fam: Family, v: Voicing, R: RoleView): FamilyDSP {
  const wobble = num(v, 'timeMsMax', 1000) <= 0
  const tMin = Math.max(1, num(v, 'timeMsMin', 20))
  const tMax = wobble ? 12 : Math.max(tMin + 10, Math.min(num(v, 'timeMsMax', 1000), 2500))
  const input = gainNode(ctx)
  const out = gainNode(ctx)
  const dryG = gainNode(ctx, wobble ? 0 : 1)
  input.connect(dryG).connect(out)
  const d = ctx.createDelay(Math.max(tMax, 3300) / 1000 + 0.05)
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
  const msOpts = (R.def('mode')?.options ?? []).some((o) => /ms|hold|short|med|long/i.test(o))
  return {
    input,
    output: out,
    native: natives(['time', 'feedback', 'mix', 'tone', 'mod', 'depth', 'rate', 'subdiv', 'wave', 'wet', 'dry'], ['mode', 'type']),
    update(p) {
      R.values = p
      const def = R.def('time')
      const opt = msOpts ? R.option('mode') : ''
      const range = opt.match(/(\d+)\s*ms/i)
      const word = opt.toLowerCase()
      let hi = range ? Number(range[1]) : tMax
      let lo = range ? hi / 4 : tMin
      if (/short/.test(word)) [lo, hi] = [tMin, tMax * 0.25]
      else if (/med/.test(word)) [lo, hi] = [tMax * 0.15, tMax * 0.6]
      else if (/long/.test(word)) [lo, hi] = [tMax * 0.3, tMax]
      let ms = wobble ? 7 : def && def.unit === 'ms' ? R.raw('time', 400) : expMap(lo, hi, R.t('time', 0.5))
      if (!wobble && p.tap_ms > 0) ms = p.tap_ms
      const sub = R.option('subdiv')
      const mul = SUBDIV.find(([re]) => re.test(sub))?.[1] ?? 1
      ms *= mul
      setParam(d.delayTime, clamp(ms, 1, Math.max(tMax, hi)) / 1000, ctx, 0.06)
      const hold = /hold/i.test(opt)
      setParam(fb.gain, wobble ? 0 : hold ? 0.995 : R.t('feedback', 0.4) * (analog ? 0.98 : 0.92), ctx)
      const m = R.t('mix', 0.4) * (R.has('wet') ? levelTaper(R.t('wet', 0.5)) : 1)
      setParam(wet.gain, wobble ? 1 / 0.62 : m * (analog ? 1.1 : 0.9), ctx)
      setParam(dryG.gain, wobble ? 0 : R.has('dry') ? levelTaper(R.t('dry', 0.5)) : 1, ctx)
      if (R.has('tone')) setParam(lp.frequency, expMap(1500, analog ? 6000 : 14000, R.t('tone', 0.5)), ctx)
      const modDef = R.def('mod')
      const modT = modDef ? (modDef.options?.length ? Math.round(R.raw('mod', 0)) / Math.max(1, modDef.max) : R.t('mod', 0)) : 0
      const depthT = R.has('depth') ? R.t('depth', 0.5) : wow ? 0.5 : 0
      setParam(osc.frequency, R.has('rate') ? expMap(0.1, 8, R.t('rate', 0.3)) : fam === 'delay-tape' ? 1.3 : 0.9, ctx)
      if (R.has('wave')) osc.type = R.t('wave', 0) >= 0.5 ? 'square' : 'sine'
      const modDepth = (wow ? wow * (wobble ? 0.0015 : 0.003) * depthT * 2 : R.has('depth') ? 0.003 * depthT : 0) + 0.0016 * modT
      setParam(depth.gain, modDepth, ctx)
      setParam(fDepth.gain, wow * 0.0004 * (R.has('depth') ? depthT * 2 : 1), ctx)
    },
    dispose() {
      osc.stop()
      flutter.stop()
    },
  }
}

export function reverbIrFor(v: Voicing, p?: CatalogPedal, option?: string): string {
  const o = (option ?? '').toLowerCase()
  if (o.includes('spring') || o === "'60s") return 'builtin:ir:spring'
  if (o.includes('plate') || o === "'70s") return 'builtin:ir:plate'
  if (o.includes('room')) return 'lib:ir-voxengo-nice-drum-room'
  if (/shimmer|cloud|bloom|swell|star|chorale|flerb|modul|shim/.test(o)) return 'lib:ir-voxengo-on-a-star'
  if (o.includes('hall') || o.includes('dynamic') || o.includes('church') || o === "'80s") return 'lib:ir-voxengo-large-wide-echo-hall'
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
    if (!own) return
    const opt = [R.option('type'), R.option('mode')].find((o) => reverbIrFor(v, undefined, o) !== reverbIrFor(v, undefined, '')) ?? ''
    if (!opt && !R.def('mode')?.options?.length && !R.def('type')?.options?.length) return
    const want = opt ? reverbIrFor(v, undefined, opt) : irId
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
    native: natives(['decay', 'tone', 'mix', 'pre', 'wet', 'dry'], ['mode', 'type']),
    update(p) {
      R.values = p
      const m = R.t('mix', 0.3)
      setParam(dry.gain, R.has('dry') ? levelTaper(R.t('dry', 0.5)) : 1 - m * 0.35, ctx)
      setParam(wet.gain, m * 1.4 * baseGain * (R.has('wet') ? levelTaper(R.t('wet', 0.5)) : 1), ctx)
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

export function pitchShifter(ctx: BaseAudioContext) {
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

const INTERVAL: Record<string, number> = { oct: 12, '2 oct': 24, '5th': 7, '4th': 5, '3rd': 4, b3rd: 3, '2nd': 2, '6th': 9, '7th': 10 }

function whammyInterval(opt: string): [number, number] | null {
  const o = opt.toLowerCase().trim()
  if (/dive/.test(o)) return [0, -24]
  if (/detune/.test(o)) return [0.15, 0.15]
  const dir = /down/.test(o) ? -1 : 1
  const pair = o.match(/^(b?\d\w*|oct)\/(b?\d\w*|oct)$/)
  if (pair) return [-(INTERVAL[pair[1]] ?? 0), INTERVAL[pair[2]] ?? 0]
  const m = o.match(/^(2 oct|oct|b?\d(?:st|nd|rd|th))/)
  if (m) return [0, dir * (INTERVAL[m[1]] ?? 12)]
  return null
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
    return { s, g, semi, lp }
  })
  const pitchMode = (str(v, 'mode') === 'pitch-shift' && typeof v.semitonesMin === 'number') || R.has('pitch') || (R.has('position') && Boolean(R.def('mode')?.options?.length))
  const whammy = R.has('position') && Boolean(R.def('mode')?.options?.length)
  return {
    input,
    output: out,
    native: natives(['wet', 'dry', 'up', 'down', 'down2', 'position', 'pitch', ...(whammy ? ['mode'] : [])]),
    update(p) {
      R.values = p
      const dryT = R.has('dry') ? R.t('dry', 0.8) : pitchMode ? 0 : 0.8
      setParam(dry.gain, R.has('dry') ? levelTaper(dryT) * 0.8 : dryT, ctx)
      shifters.forEach(({ s, g, semi, lp }, i) => {
        let w = R.has('wet') ? R.t('wet', 0.6) : 0.6
        if (semi > 0 && R.has('up')) w = R.t('up', 0.5)
        if (semi < 0 && R.has('down')) w = i > 0 && R.has('down2') ? R.t('down2', 0) : R.t('down', 0.6)
        if (pitchMode && i === 0) w = 0.9
        setParam(g.gain, w * 1.1, ctx)
        if (whammy && i === 0) {
          const iv = whammyInterval(R.option('mode')) ?? [0, 12]
          const semis = iv[0] + (iv[1] - iv[0]) * R.t('position', 0)
          s.set(semis)
          setParam(lp.frequency, 9000, ctx)
          setParam(dry.gain, /\//.test(R.option('mode')) || /detune/i.test(R.option('mode')) ? 0.7 : 0, ctx)
        } else if (R.has('pitch') && i === 0) {
          const d = R.def('pitch')!
          const steps = d.step === 1 ? Math.round(R.raw('pitch', 0)) : Math.round(R.t('pitch', 0) * 7)
          s.set(steps >= 7 ? -12 : -1 - steps)
          setParam(lp.frequency, 9000, ctx)
        } else if (pitchMode && typeof v.semitonesMin === 'number') {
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
    native: natives(['position']),
    update(p) {
      R.values = p
      const t = R.t('position', 0.8)
      setParam(g.gain, taper(t, 'A', 0.15) * 1.6 / 0.15 * 0.15 * 4, ctx)
    },
  }
}

function thru(ctx: BaseAudioContext): FamilyDSP {
  const g = gainNode(ctx)
  return { input: g, output: g, native: new Map(), update() {} }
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
      return thru(ctx)
  }
}

export const CAL_TARGET = (fam: Family) =>
  isDrive(fam) ? 4 : fam === 'compressor' ? 2 : fam === 'volume' || fam === 'wah' || fam === 'noise-gate' ? 0 : 0.5

export function remapParams(p: CatalogPedal, saved: Record<string, number>): Record<string, number> {
  const { params, roles } = pedalParams(p)
  const ids = new Set(params.map((d) => d.id))
  const stale = Object.keys(saved).filter((k) => !ids.has(k))
  if (!stale.length) return saved
  const fam = familyOf(p)
  const names = Object.keys(saved)
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(saved)) if (ids.has(k)) out[k] = v
  for (const k of stale) {
    const r = roleOf(fam, k, names)
    const d = params.find((x) => roles[x.id] === r && !(x.id in out))
    if (d) out[d.id] = clamp(saved[k], d.min, d.max)
  }
  return out
}
