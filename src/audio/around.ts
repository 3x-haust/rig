import type { Services } from './types'
import { biquad, chain, clamp, CLIP_SPAN, dbToGain, expMap, gainNode, setParam, shaper } from './util'
import { diffEffect, indexEffect, optionEffect, type Effect } from './options'
import { levelTaper } from './taper'
import { aligner, compLatency, shaperLatency } from './latency'
import { pitchShifter, RoleView } from './families'

export type Center = 'native' | 'shared' | [number, number] | null

const SKIP = /^(band:|util$|ramp$|freeze$|subdiv$|script$|order$|tone_bypass$|gain_b$|gain_select$|mode_native$)/

const OPTION_ROLES = /^(voice|mode|type|character|character2|gain_range|clip|voltage|push|grunt|eq_shape|shape|attack|input|range|mid_freq|lomid_freq|himid_freq|bass_freq|ratio|boost|bright|gain|growl|bite)$/

const NEUTRAL: Record<string, number> = { level: 0.5, level2: 0.5, dry: 0, wet: 0.5, blend: 1, mix: 1 }

const labelHz = (label: string) => (label.match(/\d+(?:\.\d+)?\s*k?/gi) ?? []).map((s) => (/k/i.test(s) ? parseFloat(s) * 1000 : parseFloat(s))).filter((x) => x >= 20)

interface SwitchInfo {
  role: string
  effects: (Effect | null)[]
  index: boolean
}

export class Around {
  input: GainNode
  output: GainNode
  coreIn: GainNode
  coreOut: GainNode
  private ctx: BaseAudioContext
  private R: RoleView
  private capture: boolean
  private driveCore: boolean
  private roles: string[]
  private switches = new Map<string, SwitchInfo>()
  private n: Record<string, AudioNode & { [k: string]: unknown }> = {}
  private stops: (() => void)[] = []
  private gate: AudioWorkletNode | null = null
  private bassHz = 100
  private gateThr = -100
  private preLatency = 0
  private cleanAlign: DelayNode

  constructor(ctx: BaseAudioContext, svc: Services, R: RoleView, opts: { capture: boolean; driveCore: boolean; shelves?: { bassHz: number; trebleHz: number } }) {
    this.ctx = ctx
    this.R = R
    this.capture = opts.capture
    this.driveCore = opts.driveCore
    this.bassHz = opts.shelves?.bassHz ?? 100
    this.roles = R.roles().filter((r) => !SKIP.test(r))
    for (const r of this.roles)
      for (const [k, d] of R.all(r).entries()) {
      if (d.step !== 1 || !(d.kind === 'switch' || d.kind === 'button' || (d.kind === 'knob' && d.options))) continue
      const n = d.max - d.min + 1
      const opts = d.options?.length ? d.options : []
      let effects = Array.from({ length: n }, (_, i) => (opts[i] ? optionEffect(r, opts[i]) : null))
      let parsed = effects.some(Boolean)
      let index = false
      if (!parsed && OPTION_ROLES.test(r) && /^(voice|mode|type|character|character2|gain_range|clip)$/.test(r) && n > 1) {
        effects = Array.from({ length: n }, (_, i) => indexEffect(r, i, n))
        parsed = true
        index = true
      }
      if (parsed) this.switches.set(k ? `${r}#${k}` : r, { role: r, effects, index })
      }
    const effAll = [...this.switches.values()].flatMap((s) => s.effects).filter(Boolean) as Effect[]
    const want = (...rs: string[]) => rs.some((r) => this.roles.includes(r))
    const eff = (k: keyof Effect) => effAll.some((e) => e[k] !== undefined && e[k] !== 0)

    const input = (this.input = gainNode(ctx))
    const output = (this.output = gainNode(ctx))
    this.coreIn = gainNode(ctx)
    this.coreOut = gainNode(ctx)
    const n = this.n as Record<string, AudioNode>
    const inG = (n.inG = gainNode(ctx))
    let head: AudioNode = inG
    input.connect(inG)
    if (want('hpf') || eff('hpf')) head = head.connect((n.hpf = biquad(ctx, 'highpass', 10, 0.7)))
    const satNeeded = (!opts.capture && !opts.driveCore && (want('gain') || eff('gainDb'))) || want('bias')
    if (satNeeded || want('sat_on')) {
      const pre = (n.satPre = gainNode(ctx, 1 / CLIP_SPAN))
      const sh = shaper(ctx, 'soft')
      const dc = biquad(ctx, 'highpass', 20, 0.7)
      const post = (n.satPost = gainNode(ctx))
      const dry = (n.satDry = gainNode(ctx, 0))
      const join = gainNode(ctx)
      head.connect(pre)
      chain(pre, sh, dc, post, join)
      chain(head, aligner(ctx, shaperLatency(ctx, sh.oversample)), dry, join)
      this.preLatency += shaperLatency(ctx, sh.oversample)
      if (want('bias')) {
        const c = ctx.createConstantSource()
        c.offset.value = 0
        c.start()
        const bg = (n.bias = gainNode(ctx, 0))
        c.connect(bg).connect(sh)
        this.stops.push(() => c.stop())
      }
      head = join
    }
    if (want('ratio', 'attack', 'release', 'attack_release', 'amount') || eff('ratio')) {
      const comp = ctx.createDynamicsCompressor()
      comp.knee.value = 6
      this.preLatency += compLatency()
      n.comp = comp
      n.compMake = gainNode(ctx)
      head = head.connect(comp).connect(n.compMake)
    }
    const boost = (n.boost = gainNode(ctx))
    head = head.connect(boost)
    if (want('threshold', 'gate')) {
      const gIn = gainNode(ctx)
      const gOut = gainNode(ctx)
      head.connect(gIn)
      gIn.connect(gOut)
      head = gOut
      svc.worklets
        .then(() => {
          const g = new AudioWorkletNode(ctx, 'rig-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], parameterData: { threshold: this.gateThr, release: 0.12 } })
          gIn.disconnect()
          gIn.connect(g).connect(gOut)
          this.gate = g
          this.applyGate()
        })
        .catch(() => undefined)
    }
    head.connect(this.coreIn)
    const wet = (n.wet = gainNode(ctx))
    const sum = gainNode(ctx)
    this.coreOut.connect(wet).connect(sum)
    const clean = (n.clean = gainNode(ctx, 0))
    this.cleanAlign = aligner(ctx, this.preLatency)
    chain(input, this.cleanAlign, clean, sum)
    let tail: AudioNode = sum
    const eq = (key: string, type: BiquadFilterType, f: number, q = 0.7) => {
      tail = tail.connect((n[key] = biquad(ctx, type, f, q, 0)))
    }
    if (want('bass', 'growl', 'grunt', 'bass_freq', 'bass_boost') || eff('bassDb')) eq('bass', 'lowshelf', opts.shelves?.bassHz ?? 100)
    if (want('lomid', 'lomid_freq')) eq('lomid', 'peaking', 500, 0.9)
    if (want('mid', 'mid_freq', 'mid_boost', 'scoop', 'shape', 'push', 'crunch') || eff('midDb')) eq('mid', 'peaking', 800, 0.8)
    if (want('himid', 'himid_freq')) eq('himid', 'peaking', 1500, 0.9)
    if (want('lf')) eq('lf', 'lowshelf', 75)
    if (want('hf')) eq('hf', 'highshelf', 10000)
    if (want('treble') || eff('trebleDb')) eq('treble', 'highshelf', opts.shelves?.trebleHz ?? 3000)
    if (want('presence', 'bite') || eff('presenceDb')) eq('presence', 'highshelf', 4500)
    if (want('bright')) eq('bright', 'highshelf', 2500)
    if (want('tone', 'character', 'character2', 'color', 'tone2')) {
      eq('tiltLo', 'lowshelf', 250)
      eq('tiltHi', 'highshelf', 1500)
    }
    if (want('manual', 'q', 'range', 'freq')) {
      tail = tail.connect((n.peak = biquad(ctx, 'peaking', 1000, 2, 0)))
    }
    if (want('filter', 'lpf') || eff('lpf')) eq('lpf', 'lowpass', 20000, 0.6)
    if (want('damp')) eq('damp', 'lowpass', 20000, 0.6)
    if (want('gain2', 'level2', 'stage2_on')) {
      const s2in = gainNode(ctx)
      const pre = (n.s2Pre = gainNode(ctx, 1 / CLIP_SPAN))
      const sh = shaper(ctx, 'soft')
      const post = (n.s2Post = gainNode(ctx))
      const dry = (n.s2Dry = gainNode(ctx, 1))
      const out = gainNode(ctx)
      tail.connect(s2in)
      chain(s2in, pre, sh, biquad(ctx, 'highpass', 20, 0.7), post, out)
      chain(s2in, aligner(ctx, shaperLatency(ctx, sh.oversample)), dry, out)
      tail = out
    }
    if (want('up') || eff('octUp')) {
      const rect = ctx.createWaveShaper()
      const c = new Float32Array(new ArrayBuffer(2049 * 4))
      for (let i = 0; i < 2049; i++) c[i] = Math.abs((i / 2048) * 2 - 1)
      rect.curve = c
      const g = (n.octUp = gainNode(ctx, 0))
      tail.connect(gainNode(ctx, 0.6)).connect(rect).connect(biquad(ctx, 'highpass', 220, 0.7)).connect(g)
      const out = gainNode(ctx)
      tail.connect(out)
      g.connect(out)
      tail = out
    }
    if (want('down', 'down2', 'pitch')) {
      const out = gainNode(ctx)
      const dry = (n.pDry = gainNode(ctx, 1))
      tail.connect(dry).connect(out)
      for (const key of ['down', 'down2', 'pitch']) {
        if (!want(key)) continue
        const s = pitchShifter(ctx)
        s.set(key === 'down' ? -12 : key === 'down2' ? -24 : 0)
        this.stops.push(s.stop)
        const g = (n[`p_${key}`] = gainNode(ctx, 0))
        ;(this.n as Record<string, unknown>)[`ps_${key}`] = s
        tail.connect(s.input)
        chain(s.output, biquad(ctx, 'lowpass', key === 'pitch' ? 9000 : 2500, 0.7), g, out)
      }
      tail = out
    }
    if (want('rate', 'depth', 'mod', 'wave', 'half') || eff('mod') || eff('vibrato')) {
      const d = ctx.createDelay(0.05)
      d.delayTime.value = 0.007
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.value = 1
      o.start()
      this.stops.push(() => o.stop())
      const depth = (n.modDepth = gainNode(ctx, 0))
      o.connect(depth).connect(d.delayTime)
      n.modOsc = o
      const out = gainNode(ctx)
      const dry = (n.modDry = gainNode(ctx, 1))
      const w = (n.modWet = gainNode(ctx, 0))
      tail.connect(dry).connect(out)
      tail.connect(d).connect(biquad(ctx, 'lowpass', 8000, 0.6)).connect(w).connect(out)
      tail = out
    }
    if (want('diffuse')) {
      const out = gainNode(ctx)
      const dry = gainNode(ctx)
      const w = (n.diff = gainNode(ctx, 0))
      tail.connect(dry).connect(out)
      const aps = [310, 770, 1900, 4100].map((f) => biquad(ctx, 'allpass', f, 0.5))
      chain(tail, ...aps, w, out)
      tail = out
    }
    const echo = (key: string, feed: boolean) => {
      const out = gainNode(ctx)
      const d = ctx.createDelay(1.2)
      d.delayTime.value = 0.3
      const fb = (n[`${key}Fb`] = gainNode(ctx, 0.3))
      const w = (n[`${key}Wet`] = gainNode(ctx, 0))
      const lp = biquad(ctx, 'lowpass', feed ? 4500 : 3500, 0.6)
      n[`${key}D`] = d
      tail.connect(out)
      chain(tail, d, lp, w, out)
      chain(lp, fb, d)
      tail = out
    }
    if (want('time', 'feedback', 'echo_time', 'echo_mix') || eff('echo')) echo('echo', true)
    if (want('decay', 'pre', 'amb_on')) echo('amb', false)
    if (want('trem') || eff('trem')) {
      const vca = (n.trem = gainNode(ctx, 1))
      const o = ctx.createOscillator()
      o.frequency.value = 4.5
      o.start()
      this.stops.push(() => o.stop())
      const dg = (n.tremDepth = gainNode(ctx, 0))
      o.connect(dg).connect(vca.gain)
      tail = tail.connect(vca)
    }
    const outG = (n.outG = gainNode(ctx))
    tail.connect(outG).connect(output)
  }

  private node<T extends AudioNode>(k: string) {
    return this.n[k] as unknown as T | undefined
  }

  private applyGate() {
    if (this.gate) setParam(this.gate.parameters.get('threshold')!, this.gateThr, this.ctx)
  }

  setCoreLatency(seconds: number) {
    this.cleanAlign.delayTime.value = Math.min(0.1, this.preLatency + seconds)
  }

  get latency() {
    return this.preLatency
  }

  update(values: Record<string, number>, center: (role: string) => Center) {
    const { ctx, R } = this
    R.values = values
    const E: Required<Pick<Effect, 'gainDb' | 'inputDb' | 'levelDb' | 'bassDb' | 'midDb' | 'trebleDb' | 'presenceDb' | 'mod' | 'octUp' | 'trem' | 'echo'>> & Effect = {
      gainDb: 0,
      inputDb: 0,
      levelDb: 0,
      bassDb: 0,
      midDb: 0,
      trebleDb: 0,
      presenceDb: 0,
      mod: 0,
      octUp: 0,
      trem: 0,
      echo: 0,
    }
    const addE = (e: Effect | null) => {
      if (!e) return
      for (const [k, v] of Object.entries(e)) {
        if (typeof v === 'number' && ['gainDb', 'inputDb', 'levelDb', 'bassDb', 'midDb', 'trebleDb', 'presenceDb', 'mod', 'octUp', 'trem', 'echo'].includes(k)) (E as unknown as Record<string, number>)[k] += v
        else if (v !== undefined) (E as unknown as Record<string, unknown>)[k] = v
      }
    }
    const act = new Map<string, number>()
    for (const r of this.roles) {
      const c = center(r)
      if (c === 'native') continue
      for (let k = 1; k < R.all(r).length; k++) {
        const extra = this.switches.get(`${r}#${k}`)
        if (extra && !(c === 'shared' && extra.index)) addE(extra.effects[Math.round(R.rawAt(r, k))] ?? null)
      }
      const sw = this.switches.get(r)
      if (sw && !(c === 'shared' && sw.index)) {
        const i = Math.round(R.raw(r, 0) - (R.def(r)?.min ?? 0))
        if (Array.isArray(c)) {
          const ci = Math.round(c[0] * (sw.effects.length - 1))
          if (c[0] === c[1] && i !== ci) addE(diffEffect(sw.effects[i], sw.effects[ci]))
          continue
        }
        addE(sw.effects[i] ?? null)
        continue
      }
      if (c === 'shared') continue
      const t = R.t(r, 0.5)
      act.set(r, Array.isArray(c) ? clamp((NEUTRAL[r] ?? 0.5) + t - clamp(t, c[0], c[1]), -0.5, 1.5) : t)
    }
    const has = (r: string) => act.has(r)
    const tv = (r: string, d = 0.5) => act.get(r) ?? d
    const on = (r: string) => (act.has(r) ? act.get(r)! >= 0.5 : true)
    const g = <T extends AudioNode>(k: string) => this.node<T>(k)
    const sp = (p: AudioParam | undefined, v: number, tc?: number) => p && setParam(p, v, ctx, tc)

    let inDb = E.inputDb
    if (has('input')) inDb += (tv('input') - 0.5) * 24
    if (this.capture) inDb += (has('gain') ? (tv('gain') - 0.5) * 24 : 0) + E.gainDb
    sp(g<GainNode>('inG')?.gain, dbToGain(inDb))

    const satDb = (has('gain') && !this.capture ? tv('gain') * 30 : 0) + (this.capture ? 0 : E.gainDb)
    const satOn = (has('gain') || E.gainDb || has('bias')) && on('sat_on')
    if (g('satPre')) {
      const lin = dbToGain(satDb)
      sp(g<GainNode>('satPre')!.gain, satOn ? lin / CLIP_SPAN : 0)
      sp(g<GainNode>('satPost')!.gain, satOn ? 1 / Math.pow(lin, 0.75) : 0)
      sp(g<GainNode>('satDry')!.gain, satOn ? 0 : 1)
      sp(g<GainNode>('bias')?.gain, has('bias') ? (tv('bias') - 0.5) * 0.9 : 0)
    }

    const comp = g<DynamicsCompressorNode>('comp')
    if (comp) {
      const ratio = E.ratio ?? (has('ratio') ? expMap(1.5, 20, tv('ratio')) : 4)
      const thr = has('amount') ? -6 - tv('amount') * 40 : -24
      sp(comp.ratio, ratio)
      sp(comp.threshold, thr)
      const ar = has('attack_release') ? tv('attack_release') : null
      sp(comp.attack, expMap(0.0001, 0.1, has('attack') ? tv('attack') : (ar ?? 0.4)))
      sp(comp.release, expMap(0.03, 1.5, has('release') ? tv('release') : (ar ?? 0.4)))
      sp(g<GainNode>('compMake')!.gain, dbToGain(-thr * (1 - 1 / ratio) * 0.5))
    }

    const boostKnob = R.def('boost')?.step !== 1
    let boostDb = has('boost') ? (boostKnob ? tv('boost') * 15 : tv('boost') >= 0.5 ? 9 : 0) : has('boost_on') && !has('level2') ? 9 : 0
    if (!on('boost_on')) boostDb = 0
    const order = R.option('order').toLowerCase()
    const post = /drive first/.test(order)
    sp(g<GainNode>('boost')!.gain, post ? 1 : dbToGain(boostDb))

    const coreOn = on('core_on')
    let wet = coreOn ? 1 : 0
    let clean = coreOn ? 0 : 1
    const bl = has('blend') ? tv('blend') : has('mix') ? tv('mix') : null
    if (bl !== null && coreOn) {
      wet = Math.sin((clamp(bl, 0, 1) * Math.PI) / 2)
      clean = Math.cos((clamp(bl, 0, 1) * Math.PI) / 2)
    }
    if (has('wet') && coreOn) wet *= levelTaper(tv('wet'))
    if (has('dry')) clean += levelTaper(tv('dry')) * 0.5
    sp(g<GainNode>('wet')!.gain, wet)
    sp(g<GainNode>('clean')!.gain, clean)

    if (g('hpf')) sp(g<BiquadFilterNode>('hpf')!.frequency, Math.max(has('hpf') ? expMap(20, 500, tv('hpf')) : 10, E.hpf ?? 10))
    const bass = g<BiquadFilterNode>('bass')
    if (bass) {
      let db = E.bassDb + (has('bass') ? (tv('bass') - 0.5) * 24 : 0)
      if (has('growl') && tv('growl') >= 0.5) db += 6
      if (has('bass_boost') && tv('bass_boost') >= 0.5) db += 6
      if (has('grunt') && !this.switches.has('grunt') && tv('grunt') >= 0.5) db += 4
      sp(bass.gain, db)
      const bf = R.def('bass_freq')
      const hzs = bf ? labelHz(bf.label) : []
      sp(bass.frequency, E.bassHz ?? (has('bass_freq') ? (bf?.step === 1 && hzs.length >= 2 ? hzs[Math.round(tv('bass_freq'))] : expMap(40, 250, tv('bass_freq'))) : this.bassHz))
    }
    const band = (key: string, role: string, freqRole: string, fDef: number) => {
      const f = g<BiquadFilterNode>(key)
      if (!f) return
      sp(f.gain, has(role) ? (tv(role) - 0.5) * 24 : 0)
      fDef = labelHz(R.def(role)?.label ?? '')[0] ?? fDef
      const fd = R.def(freqRole)
      const hzs = fd ? labelHz(fd.label) : []
      const opt = this.switches.get(freqRole)
      const i = Math.round(R.raw(freqRole, 0))
      const fromOpt = opt?.effects[i]?.midHz
      sp(f.frequency, fromOpt ?? (has(freqRole) ? (fd?.step === 1 && hzs.length >= 2 ? hzs[clamp(i, 0, hzs.length - 1)] : expMap(fDef / 3, fDef * 3, tv(freqRole))) : fDef))
    }
    band('lomid', 'lomid', 'lomid_freq', 500)
    band('himid', 'himid', 'himid_freq', 1500)
    const mid = g<BiquadFilterNode>('mid')
    if (mid) {
      let db = E.midDb + (has('mid') ? (tv('mid') - 0.5) * 20 : 0)
      if (has('mid_boost') && tv('mid_boost') >= 0.5) db += 6
      if (has('scoop') && tv('scoop') >= 0.5) db -= 8
      if (has('shape')) db += (tv('shape') - 0.5) * 16
      if (has('push') && tv('push') >= 0.5) db += 4
      if (has('crunch') && tv('crunch') >= 0.5) db += 3
      sp(mid.gain, db)
      const md = R.def('mid_freq')
      const hzs = md ? labelHz(md.label) : []
      const i = Math.round(R.raw('mid_freq', 0))
      const own = labelHz(R.def('mid')?.label ?? '')[0]
      sp(mid.frequency, E.midHz ?? (has('mid_freq') ? (md?.step === 1 && hzs.length >= 2 ? hzs[clamp(i, 0, hzs.length - 1)] : expMap(200, 3000, tv('mid_freq'))) : (own ?? 800)))
    }
    sp(g<BiquadFilterNode>('lf')?.gain, has('lf') ? (tv('lf') - 0.5) * 24 : 0)
    sp(g<BiquadFilterNode>('hf')?.gain, has('hf') ? (tv('hf') - 0.5) * 30 : 0)
    sp(g<BiquadFilterNode>('treble')?.gain, E.trebleDb + (has('treble') ? (tv('treble') - 0.5) * 24 : 0))
    sp(g<BiquadFilterNode>('presence')?.gain, E.presenceDb + (has('presence') ? (tv('presence') - 0.5) * 20 : 0) + (has('bite') && tv('bite') >= 0.5 ? 6 : 0))
    const br = R.def('bright')
    sp(g<BiquadFilterNode>('bright')?.gain, has('bright') ? (br?.step === 1 ? (tv('bright') >= 0.5 ? 6 : 0) : tv('bright') * 10) : 0)
    let tilt = 0
    for (const r of ['tone', 'color', 'character', 'character2']) if (has(r)) tilt += (tv(r) - 0.5) * (r.startsWith('character') ? 10 : 16)
    if (has('tone2') && on('stage2_on')) tilt += (tv('tone2') - 0.5) * 10
    sp(g<BiquadFilterNode>('tiltHi')?.gain, tilt)
    sp(g<BiquadFilterNode>('tiltLo')?.gain, -tilt * 0.4)
    const peak = g<BiquadFilterNode>('peak')
    if (peak) {
      const pr = has('manual') ? 'manual' : has('range') ? 'range' : has('freq') ? 'freq' : null
      sp(peak.frequency, pr ? expMap(250, 3500, tv(pr)) : 1000)
      sp(peak.gain, pr ? (pr === 'range' ? 6 : 9) : has('q') ? 6 : 0)
      sp(peak.Q, has('q') ? expMap(0.7, 10, tv('q')) : 2)
    }
    const lpf = g<BiquadFilterNode>('lpf')
    if (lpf) {
      let f = 20000
      if (has('filter')) f = expMap(16000, 600, tv('filter'))
      if (has('lpf')) f = Math.min(f, expMap(800, 20000, tv('lpf')))
      if (E.lpf) f = Math.min(f, E.lpf)
      sp(lpf.frequency, f)
    }
    sp(g<BiquadFilterNode>('damp')?.frequency, has('damp') ? expMap(16000, 1500, tv('damp')) : 20000)

    if (g('s2Pre')) {
      const generic = this.driveCore && has('stage2_on') && !has('gain2') && !has('level2')
      const s2 = on('stage2_on') && (has('gain2') || has('level2') || generic)
      const drive = has('gain2') || generic
      const lin = dbToGain(has('gain2') ? tv('gain2') * 30 : generic ? 12 : 0)
      const l2 = has('level2') ? levelTaper(tv('level2')) : 1
      sp(g<GainNode>('s2Pre')!.gain, s2 && drive ? lin / CLIP_SPAN : 0)
      sp(g<GainNode>('s2Post')!.gain, s2 && drive ? l2 / Math.pow(lin, 0.75) : 0)
      sp(g<GainNode>('s2Dry')!.gain, s2 && drive ? 0 : s2 ? l2 : 1)
    }
    sp(g<GainNode>('octUp')?.gain, (has('up') ? tv('up') : 0) + E.octUp)
    if (g('pDry')) {
      let any = 0
      for (const key of ['down', 'down2', 'pitch']) {
        const pg = g<GainNode>(`p_${key}`)
        if (!pg || !has(key)) continue
        const w = key === 'pitch' ? 1 : tv(key)
        any = Math.max(any, w)
        sp(pg.gain, w * 1.1)
        if (key === 'pitch') {
          const ps = (this.n as Record<string, unknown>).ps_pitch as { set(s: number): void }
          ps.set(Math.round((tv('pitch') - 0.5) * 24))
        }
      }
      sp(g<GainNode>('pDry')!.gain, has('pitch') ? 0.5 : 1)
      void any
    }
    if (g('modDepth')) {
      const m = (has('mod') ? (R.def('mod')?.step === 1 ? (tv('mod') >= 0.5 ? 0.7 : 0) : tv('mod')) : 0) + E.mod
      const depth = has('depth') ? tv('depth') : m || (has('rate') || has('wave') ? 0.5 : 0)
      let rate = has('rate') ? expMap(0.1, 8, tv('rate')) : 0.9
      if (has('half') && tv('half') >= 0.5) rate /= 2
      const osc = this.n.modOsc as unknown as OscillatorNode
      sp(osc.frequency, rate)
      if (has('wave')) osc.type = tv('wave') >= 0.5 ? 'square' : 'triangle'
      sp(g<GainNode>('modDepth')!.gain, depth * 0.004)
      const vib = Boolean(E.vibrato)
      sp(g<GainNode>('modWet')!.gain, depth > 0 ? (vib ? 1 : 0.6) : 0)
      sp(g<GainNode>('modDry')!.gain, depth > 0 ? (vib ? 0 : 0.8) : 1)
    }
    sp(g<GainNode>('diff')?.gain, has('diffuse') ? tv('diffuse') * 0.9 : 0)
    if (g('echoD')) {
      const ed = g<DelayNode>('echoD')!
      const tr = has('echo_time') ? 'echo_time' : has('time') ? 'time' : null
      sp(ed.delayTime, tr ? expMap(0.04, 0.9, tv(tr)) : 0.32, 0.06)
      sp(g<GainNode>('echoFb')!.gain, has('feedback') ? tv('feedback') * 0.85 : 0.3)
      const w = (has('echo_mix') ? tv('echo_mix') : has('time') || has('feedback') ? 0.4 : 0) + E.echo
      sp(g<GainNode>('echoWet')!.gain, w)
    }
    if (g('ambD')) {
      const amb = on('amb_on') && (has('decay') || has('pre'))
      sp(g<DelayNode>('ambD')!.delayTime, 0.035 + (has('pre') ? tv('pre') * 0.2 : 0), 0.06)
      sp(g<GainNode>('ambFb')!.gain, has('decay') ? 0.3 + tv('decay') * 0.6 : 0.5)
      sp(g<GainNode>('ambWet')!.gain, amb ? 0.4 : 0)
    }
    if (g('trem')) {
      const d = clamp(E.trem, 0, 1) * 0.5
      sp(g<GainNode>('trem')!.gain, 1 - d)
      sp(g<GainNode>('tremDepth')!.gain, d)
    }
    let out = dbToGain(E.levelDb + (post ? boostDb : 0))
    if (has('level')) out *= levelTaper(tv('level'))
    if (has('level2') && !g('s2Pre') && on('boost_on')) out *= levelTaper(tv('level2'))
    if (has('position')) out *= Math.pow(tv('position'), 2) * 1.6
    if (has('out_boost') && tv('out_boost') >= 0.5) out *= dbToGain(10)
    if (E.mute) out = 0
    sp(g<GainNode>('outG')!.gain, out)

    if (this.gate || has('threshold') || has('gate')) {
      this.gateThr = has('threshold') ? -85 + tv('threshold') * 60 : has('gate') && tv('gate') >= 0.5 ? -55 : -100
      this.applyGate()
    }
  }

  dispose() {
    this.stops.forEach((f) => f())
  }
}
