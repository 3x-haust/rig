import type { DSP, ModelDef, ParamDef, Services, AssetData } from './types'
import {
  biquad,
  chain,
  CLIP_SPAN,
  dbToGain,
  expMap,
  gainNode,
  setParam,
  shaper,
  softSquareWave,
  type ClipShape,
} from './util'
import { shapeDecay } from './ir'
import { levelTaper, opampGain, rcCorner, taper } from './taper'
import { aligner, shaperLatency } from './latency'
import { irGainDb, type ModelInfo, type RigNode } from 'rig-engine'
import { PEDAL_PREFIX, pedalModel, setCabBase, setLegacyModels } from './pedal'

const k = (id: string, label: string, def = 5, extra: Partial<ParamDef> = {}): ParamDef => ({
  id,
  label,
  min: 0,
  max: 10,
  default: def,
  step: 0.1,
  ...extra,
})

const t10 = (v: number) => v / 10

const levelGain = (v: number, makeupDb: number) => dbToGain(makeupDb) * levelTaper(t10(v))

const linearLevel = (v: number, makeupDb: number) => dbToGain(makeupDb) * 2 * t10(v)

const db = (x: number) => 20 * Math.log10(x)

interface DriveCore {
  input: GainNode
  output: GainNode
  hp: BiquadFilterNode
  hump: BiquadFilterNode
  drive: GainNode
  shaper: WaveShaperNode
  postLp: BiquadFilterNode
  dirty: GainNode
  clean: GainNode
  sum: GainNode
  latency: number
}

function driveCore(
  ctx: AudioContext,
  o: { hp: number; hump?: [number, number, number]; clip: ClipShape; postLp: number; dirty: number; clean?: number },
): DriveCore {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const hp = biquad(ctx, 'highpass', o.hp, 0.6)
  const hump = o.hump ? biquad(ctx, 'peaking', o.hump[0], o.hump[1], o.hump[2]) : biquad(ctx, 'peaking', 1000, 1, 0)
  const drive = gainNode(ctx, 1)
  const sh = shaper(ctx, o.clip)
  const dc = biquad(ctx, 'highpass', 18, 0.7)
  const postLp = biquad(ctx, 'lowpass', o.postLp, 0.6)
  const dirty = gainNode(ctx, o.dirty)
  const clean = gainNode(ctx, o.clean ?? 0)
  const sum = gainNode(ctx)
  const latency = shaperLatency(ctx, sh.oversample)
  chain(input, hp, hump, drive, sh, dc, postLp, dirty, sum)
  chain(input, aligner(ctx, latency), clean, sum)
  return { input, output, hp, hump, drive, shaper: sh, postLp, dirty, clean, sum, latency }
}

const preGain = (db: number) => dbToGain(db) / CLIP_SPAN

const ts808: ModelDef = {
  id: 'ibanez-ts808',
  category: 'drive',
  brand: 'Ibanez',
  name: 'TS808 Tube Screamer',
  blurb: '미드가 볼록하게 올라오는 오버드라이브. 앰프를 밀어 줄 때 많이 써요.',
  params: [k('drive', 'OVERDRIVE', 4), k('level', 'LEVEL', 6), k('tone', 'TONE', 5)],
  look: { style: 'stomp', body: '#3f8f4f', body2: '#2f7440', ink: '#f2efe2', knob: 'black', logo: 'block', title: 'TUBE SCREAMER', sub: 'TS808 OVERDRIVE PRO' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 720, hump: [720, 0.7, 2], clip: 'soft', postLp: 6000, dirty: 0.34, clean: 1 })
    const toneLp = biquad(ctx, 'lowpass', 2000, 0.5)
    const level = gainNode(ctx)
    chain(c.sum, toneLp, level, c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency,
      update(p) {
        setParam(c.drive.gain, preGain(db(opampGain(t10(p.drive), 51e3, 500e3, 4.7e3, 'A', 0.1))), ctx)
        setParam(toneLp.frequency, expMap(700, 7500, t10(p.tone)), ctx)
        setParam(level.gain, levelGain(p.level, -11.8), ctx)
      },
    }
  },
}

const klon: ModelDef = {
  id: 'klon-centaur',
  category: 'drive',
  brand: 'Klon',
  name: 'Centaur',
  blurb: '원음을 살리면서 살짝 밀어 주는 투명한 오버드라이브.',
  params: [k('gain', 'GAIN', 3), k('treble', 'TREBLE', 5), k('output', 'OUTPUT', 6)],
  look: { style: 'stomp', body: '#c9a64b', body2: '#a9862f', ink: '#2b2113', knob: 'chicken', logo: 'serif', title: 'KLON', sub: 'CENTAUR · PROFESSIONAL OVERDRIVE' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 160, hump: [1000, 0.6, 1.5], clip: 'germanium', postLp: 9000, dirty: 0.42, clean: 1 })
    const treble = biquad(ctx, 'highshelf', 1800, 0.7, 0)
    const out = gainNode(ctx)
    chain(c.sum, treble, out, c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency,
      update(p) {
        const g = t10(p.gain)
        setParam(c.drive.gain, preGain(db(1 + 422e3 / (17e3 + 100e3 * (1 - g)))), ctx)
        setParam(c.clean.gain, 1 - g * 0.75, ctx)
        setParam(treble.gain, -9 + t10(p.treble) * 16, ctx)
        setParam(out.gain, levelGain(p.output, -3.9), ctx)
      },
    }
  },
}

const bd2: ModelDef = {
  id: 'boss-bd2',
  category: 'drive',
  brand: 'BOSS',
  name: 'BD-2 Blues Driver',
  blurb: '피킹 세기에 따라 깨끗함과 크런치가 오가는 앰프 같은 드라이브.',
  params: [k('level', 'LEVEL', 6), k('tone', 'TONE', 5), k('gain', 'GAIN', 4)],
  look: { style: 'boss', body: '#2c5ea8', ink: '#f4f4f4', knob: 'boss', title: 'Blues Driver', sub: 'BD-2' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 90, hump: [900, 0.5, -1], clip: 'tube', postLp: 7000, dirty: 0.4 })
    const sh2 = shaper(ctx, 'soft')
    const pre2 = gainNode(ctx, 1 / CLIP_SPAN * 2)
    const tone = biquad(ctx, 'highshelf', 1400, 0.7, 0)
    const level = gainNode(ctx)
    c.dirty.disconnect()
    chain(c.dirty, pre2, sh2, gainNode(ctx, 0.5), c.sum)
    chain(c.sum, tone, level, c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency * 2,
      update(p) {
        setParam(c.drive.gain, preGain(10 + t10(p.gain) * 34), ctx)
        setParam(tone.gain, -10 + t10(p.tone) * 18, ctx)
        setParam(level.gain, levelGain(p.level, -9.3), ctx)
      },
    }
  },
}

const hp1 = (ctx: BaseAudioContext, fc: number) => {
  const k = Math.tan((Math.PI * fc) / ctx.sampleRate)
  return ctx.createIIRFilter([1 / (1 + k), -1 / (1 + k)], [1, (k - 1) / (k + 1)])
}

function lp1(ctx: BaseAudioContext, fc: number) {
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  let node: IIRFilterNode | null = null
  let cur = 0
  const set = (f: number) => {
    const next = Math.min(f, ctx.sampleRate * 0.45)
    if (node && Math.abs(next - cur) / cur < 0.01) return
    cur = next
    const k = Math.tan((Math.PI * next) / ctx.sampleRate)
    const fresh = ctx.createIIRFilter([k / (1 + k), k / (1 + k)], [1, (k - 1) / (k + 1)])
    input.connect(fresh).connect(output)
    if (node) {
      input.disconnect(node)
      node.disconnect()
    }
    node = fresh
  }
  set(fc)
  return { input, output, set }
}

function ratGainAt(r: number, f: number) {
  const w = 2 * Math.PI * f
  const branch = (res: number, cap: number) => {
    const im = -1 / (w * cap)
    const m = res * res + im * im
    return [res / m, -im / m]
  }
  const [a, b] = branch(560, 4.7e-6)
  const [c, d] = branch(47, 2.2e-6)
  return Math.hypot(1 + r * (a + c), r * (b + d))
}

const rat: ModelDef = {
  id: 'proco-rat2',
  category: 'drive',
  brand: 'ProCo',
  name: 'RAT 2',
  blurb: '거칠고 두꺼운 디스토션. FILTER를 올릴수록 어두워져요.',
  params: [k('dist', 'DISTORTION', 5), k('filter', 'FILTER', 4), k('volume', 'VOLUME', 5)],
  look: { style: 'tall', body: '#1d1d1d', body2: '#111', ink: '#f1f1f1', knob: 'black', logo: 'stencil', title: 'RAT', sub: 'DISTORTION', led: '#ff3b2f' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 20, clip: 'hard', postLp: 20000, dirty: 0.3 })
    c.hump.disconnect()
    c.drive.disconnect()
    c.drive.gain.value = 1 / CLIP_SPAN
    const direct = gainNode(ctx, 1)
    const g1 = gainNode(ctx, 0)
    const g2 = gainNode(ctx, 0)
    c.hump.connect(direct).connect(c.drive)
    c.hump.connect(hp1(ctx, 1 / (2 * Math.PI * 560 * 4.7e-6))).connect(g1).connect(c.drive)
    c.hump.connect(hp1(ctx, 1 / (2 * Math.PI * 47 * 2.2e-6))).connect(g2).connect(c.drive)
    const gbw = lp1(ctx, 20000)
    c.drive.connect(gbw.input)
    gbw.output.connect(c.shaper)
    const filter = lp1(ctx, 8000)
    const vol = gainNode(ctx)
    c.sum.connect(filter.input)
    chain(filter.output, vol, c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency,
      update(p) {
        const r = 100e3 * taper(t10(p.dist), 'A', 0.1)
        setParam(g1.gain, r / 560, ctx)
        setParam(g2.gain, r / 47, ctx)
        gbw.set(316e3 / ratGainAt(r, 1000))
        filter.set(rcCorner(1.5e3 + 100e3 * taper(t10(p.filter), 'A', 0.1), 3.3e-9))
        setParam(vol.gain, levelGain(p.volume, -10.8), ctx)
      },
    }
  },
}

const ds1: ModelDef = {
  id: 'boss-ds1',
  category: 'drive',
  brand: 'BOSS',
  name: 'DS-1 Distortion',
  blurb: '날카롭고 단단한 디스토션. TONE으로 미드 스쿱을 조절해요.',
  params: [k('level', 'LEVEL', 6), k('tone', 'TONE', 5), k('dist', 'DIST', 6)],
  look: { style: 'boss', body: '#f06a1d', ink: '#151515', knob: 'boss', title: 'DISTORTION', sub: 'DS-1' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 110, hump: [700, 0.7, 2], clip: 'hard', postLp: 9000, dirty: 0.3 })
    const lp = biquad(ctx, 'lowpass', 234, 0.5)
    const hp = biquad(ctx, 'highpass', 1063, 0.5)
    const lpG = gainNode(ctx, 0.5)
    const hpG = gainNode(ctx, 0.5)
    const level = gainNode(ctx)
    c.sum.connect(lp).connect(lpG).connect(level)
    c.sum.connect(hp).connect(hpG).connect(level)
    level.connect(c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency,
      update(p) {
        const t = t10(p.tone)
        setParam(c.drive.gain, preGain(16 + db(1 + 20.1 * taper(t10(p.dist), 'A', 0.1))), ctx)
        setParam(lpG.gain, 1.6 * (1 - t), ctx)
        setParam(hpG.gain, 2.2 * t, ctx)
        setParam(level.gain, levelGain(p.level, -13.2), ctx)
      },
    }
  },
}

const bigMuff: ModelDef = {
  id: 'ehx-big-muff',
  category: 'drive',
  brand: 'Electro-Harmonix',
  name: 'Big Muff Pi',
  blurb: '서스테인이 길고 미드가 파인 두꺼운 퍼즈.',
  params: [k('volume', 'VOLUME', 5), k('tone', 'TONE', 5), k('sustain', 'SUSTAIN', 6)],
  look: { style: 'wide', body: '#d8d8d2', body2: '#c4c4bc', ink: '#c42a20', knob: 'black', logo: 'italic', title: 'Big Muff π', sub: 'DISTORTION / SUSTAINER' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 70, clip: 'soft', postLp: 5000, dirty: 1 })
    const inter = biquad(ctx, 'highpass', 120, 0.7)
    const g2 = gainNode(ctx, dbToGain(25.2) / CLIP_SPAN)
    const sh2 = shaper(ctx, 'soft')
    const lp2 = biquad(ctx, 'lowpass', 4000, 0.6)
    c.dirty.disconnect()
    chain(c.dirty, inter, g2, sh2, lp2)
    const lp = biquad(ctx, 'lowpass', 723, 0.5)
    const hp = biquad(ctx, 'highpass', 1809, 0.5)
    const lpG = gainNode(ctx)
    const hpG = gainNode(ctx)
    const vol = gainNode(ctx)
    lp2.connect(lp).connect(lpG).connect(vol)
    lp2.connect(hp).connect(hpG).connect(vol)
    vol.connect(c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency * 2,
      update(p) {
        const t = t10(p.tone)
        setParam(c.drive.gain, preGain(23.4 + db(0.02 + 0.98 * t10(p.sustain))), ctx)
        setParam(lpG.gain, 0.5 * (1 - t), ctx)
        setParam(hpG.gain, 0.75 * t, ctx)
        setParam(vol.gain, linearLevel(p.volume, -11.5), ctx)
      },
    }
  },
}

const fuzzFace: ModelDef = {
  id: 'dunlop-fuzz-face',
  category: 'drive',
  brand: 'Dallas Arbiter',
  name: 'Fuzz Face',
  blurb: '60년대 게르마늄 퍼즈. 기타 볼륨을 줄이면 깨끗해져요.',
  params: [k('volume', 'VOLUME', 5), k('fuzz', 'FUZZ', 7)],
  look: { style: 'stomp', body: '#b8202a', body2: '#9c141e', ink: '#f6f2ea', knob: 'chrome', logo: 'script', title: 'Fuzz Face', sub: 'DALLAS ARBITER' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 45, clip: 'asym', postLp: 5200, dirty: 0.38 })
    const vol = gainNode(ctx)
    chain(c.sum, vol, c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency,
      update(p) {
        setParam(c.drive.gain, preGain(18 + t10(p.fuzz) * 37), ctx)
        setParam(vol.gain, levelGain(p.volume, -10.4), ctx)
      },
    }
  },
}

const epBoost: ModelDef = {
  id: 'xotic-ep-booster',
  category: 'drive',
  brand: 'Xotic',
  name: 'EP Booster',
  blurb: '깨끗한 부스터. 켜 두기만 해도 소리가 살짝 반짝여요.',
  params: [k('boost', 'BOOST', 3), { id: 'bright', label: 'BRIGHT', min: 0, max: 1, default: 0, step: 1, kind: 'switch' }],
  look: { style: 'mxr', body: '#c7cbcf', body2: '#aeb3b8', ink: '#1d1d1d', knob: 'black', logo: 'block', title: 'EP BOOSTER', sub: 'XOTIC' },
  build(ctx) {
    const input = gainNode(ctx)
    const hp = biquad(ctx, 'highpass', 30, 0.7)
    const shelf = biquad(ctx, 'highshelf', 3000, 0.7, 1.5)
    const g = gainNode(ctx)
    const sat = ctx.createWaveShaper()
    const n = 4096
    const curve = new Float32Array(new ArrayBuffer(n * 4))
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1
      curve[i] = Math.tanh(x * 1.4) / Math.tanh(1.4)
    }
    sat.curve = curve
    sat.oversample = '2x'
    const out = gainNode(ctx)
    chain(input, hp, shelf, g, sat, out)
    return {
      input,
      output: out,
      update(p) {
        setParam(g.gain, dbToGain(t10(p.boost) * 20), ctx)
        setParam(shelf.gain, p.bright ? 5 : 1.5, ctx)
      },
    }
  },
}

const b7k: ModelDef = {
  id: 'darkglass-b7k',
  category: 'drive',
  brand: 'Darkglass',
  name: 'Microtubes B7K',
  blurb: '베이스용 프리앰프·드라이브. 원음과 섞어서 저음을 지켜요.',
  params: [
    k('level', 'LEVEL', 5),
    k('blend', 'BLEND', 5),
    k('drive', 'DRIVE', 5),
    k('bass', 'BASS', 5),
    k('lomids', 'LO MIDS', 5),
    k('himids', 'HI MIDS', 5),
    k('treble', 'TREBLE', 5),
  ],
  look: { style: 'wide', body: '#202124', body2: '#141517', ink: '#e9e9e9', knob: 'white', logo: 'mono', title: 'MICROTUBES B7K', sub: 'DARKGLASS ELECTRONICS' },
  build(ctx) {
    const c = driveCore(ctx, { hp: 260, clip: 'soft', postLp: 4800, dirty: 0.4, clean: 0.5 })
    const bass = biquad(ctx, 'lowshelf', 80, 0.7, 0)
    const lo = biquad(ctx, 'peaking', 500, 0.9, 0)
    const hi = biquad(ctx, 'peaking', 1500, 0.9, 0)
    const tr = biquad(ctx, 'highshelf', 5000, 0.7, 0)
    const level = gainNode(ctx)
    chain(c.sum, bass, lo, hi, tr, level, c.output)
    return {
      input: c.input,
      output: c.output,
      latency: c.latency,
      update(p) {
        const b = t10(p.blend)
        setParam(c.drive.gain, preGain(10 + t10(p.drive) * 34), ctx)
        setParam(c.clean.gain, 1 - b, ctx)
        setParam(c.dirty.gain, 0.45 * b, ctx)
        setParam(bass.gain, (t10(p.bass) - 0.5) * 24, ctx)
        setParam(lo.gain, (t10(p.lomids) - 0.5) * 24, ctx)
        setParam(hi.gain, (t10(p.himids) - 0.5) * 24, ctx)
        setParam(tr.gain, (t10(p.treble) - 0.5) * 24, ctx)
        setParam(level.gain, levelGain(p.level, -6.8), ctx)
      },
    }
  },
}

const dynaComp: ModelDef = {
  id: 'mxr-dyna-comp',
  category: 'dynamics',
  brand: 'MXR',
  name: 'Dyna Comp',
  blurb: '찰랑거리는 클린, 컨트리 치킨피킹에 쓰는 컴프레서.',
  params: [k('output', 'OUTPUT', 5), k('sens', 'SENSITIVITY', 5)],
  look: { style: 'mxr', body: '#c3262e', body2: '#a51b22', ink: '#f7f3ea', knob: 'black', logo: 'block', title: 'dyna comp', sub: 'MXR' },
  build(ctx) {
    const input = gainNode(ctx)
    const comp = ctx.createDynamicsCompressor()
    comp.ratio.value = 12
    comp.attack.value = 0.005
    comp.release.value = 1
    comp.knee.value = 8
    const out = gainNode(ctx)
    chain(input, comp, out)
    return {
      input,
      output: out,
      update(p) {
        const s = t10(p.sens)
        setParam(comp.threshold, -8 - s * 42, ctx)
        setParam(out.gain, dbToGain(s * 18) * levelGain(p.output, -12.7), ctx)
      },
    }
  },
}

const decimator: ModelDef = {
  id: 'isp-decimator',
  category: 'dynamics',
  brand: 'iSP',
  name: 'Decimator II',
  blurb: '하이게인에서 연주를 멈췄을 때 잡음을 바로 끊어 줘요.',
  params: [k('thr', 'THRESHOLD', 4)],
  look: { style: 'mxr', body: '#1a1a1a', body2: '#0d0d0d', ink: '#e6e6e6', knob: 'red', logo: 'mono', title: 'DECIMATOR II', sub: 'iSP TECHNOLOGIES', led: '#ff3b2f' },
  build(ctx, svc) {
    const input = gainNode(ctx)
    const output = gainNode(ctx)
    let node: AudioWorkletNode | null = null
    let last: Record<string, number> = {}
    input.connect(output)
    svc.worklets.then(() => {
      node = new AudioWorkletNode(ctx, 'rig-gate', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        parameterData: { threshold: -80 + t10(last.thr ?? 4) * 55, release: 0.06 },
      })
      input.disconnect()
      input.connect(node).connect(output)
      apply(last)
    })
    const apply = (p: Record<string, number>) => {
      if (!node || p.thr === undefined) return
      setParam(node.parameters.get('threshold')!, -80 + t10(p.thr) * 55, ctx)
      setParam(node.parameters.get('release')!, 0.06, ctx)
    }
    return {
      input,
      output,
      update(p) {
        last = p
        apply(p)
      },
      dispose() {
        node?.disconnect()
      },
    }
  },
}

function graphicEq(id: string, name: string, bands: number[], look: ModelDef['look'], blurb: string): ModelDef {
  return {
    id,
    category: 'eq',
    brand: 'BOSS',
    name,
    blurb,
    params: [
      ...bands.map((f, i) => ({
        id: `b${i}`,
        label: f >= 1000 ? `${f / 1000}k` : `${f}`,
        min: -15,
        max: 15,
        default: 0,
        step: 0.5,
        kind: 'mini' as const,
        unit: 'dB',
      })),
      { id: 'level', label: 'LEVEL', min: -15, max: 15, default: 0, step: 0.5, kind: 'mini' as const, unit: 'dB' },
    ],
    look,
    build(ctx) {
      const input = gainNode(ctx)
      const filters = bands.map((f, i) =>
        biquad(ctx, i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking', f, 1.4, 0),
      )
      const level = gainNode(ctx)
      chain(input, ...filters, level)
      return {
        input,
        output: level,
        update(p) {
          filters.forEach((f, i) => setParam(f.gain, p[`b${i}`] ?? 0, ctx))
          setParam(level.gain, dbToGain(p.level ?? 0), ctx)
        },
      }
    },
  }
}

const ge7 = graphicEq(
  'boss-ge7',
  'GE-7 Equalizer',
  [100, 200, 400, 800, 1600, 3200, 6400],
  { style: 'boss', body: '#f1f1ee', ink: '#1a1a1a', knob: 'boss', title: 'EQUALIZER', sub: 'GE-7' },
  '7밴드 그래픽 EQ. 솔로 때 미드 부스트로도 좋아요.',
)

const geb7 = graphicEq(
  'boss-geb7',
  'GEB-7 Bass Equalizer',
  [50, 120, 400, 500, 800, 4500, 10000],
  { style: 'boss', body: '#2f4fa0', ink: '#f2f2f2', knob: 'boss', title: 'BASS EQUALIZER', sub: 'GEB-7' },
  '베이스용 7밴드 EQ.',
)

const cryBaby: ModelDef = {
  id: 'dunlop-crybaby',
  category: 'filter',
  brand: 'Dunlop',
  name: 'Cry Baby GCB95',
  blurb: '와우. 발 대신 노브(나중엔 MIDI 페달)로 위치를 움직여요.',
  params: [k('pos', 'TOE ◂▸ HEEL', 5)],
  look: { style: 'tall', body: '#1b1b1b', body2: '#0f0f0f', ink: '#e8e8e8', knob: 'black', logo: 'script', title: 'Cry Baby', sub: 'DUNLOP · GCB95' },
  build(ctx) {
    const input = gainNode(ctx)
    const hp = biquad(ctx, 'highpass', 120, 0.7)
    const peak = biquad(ctx, 'peaking', 700, 4.5, 16)
    const lp = biquad(ctx, 'lowpass', 2500, 3)
    const out = gainNode(ctx, 0.55)
    chain(input, hp, peak, lp, out)
    return {
      input,
      output: out,
      update(p) {
        const f = expMap(2200, 400, t10(p.pos))
        setParam(peak.frequency, f, ctx, 0.02)
        setParam(lp.frequency, f * 1.6, ctx, 0.02)
      },
    }
  },
}

function lfoSetup(ctx: AudioContext, type: OscillatorType | 'softsquare' = 'triangle') {
  const osc = ctx.createOscillator()
  if (type === 'softsquare') osc.setPeriodicWave(softSquareWave(ctx))
  else osc.type = type
  osc.start()
  return osc
}

const ce2: ModelDef = {
  id: 'boss-ce2',
  category: 'mod',
  brand: 'BOSS',
  name: 'CE-2 Chorus',
  blurb: '80년대 클린 톤의 따뜻한 아날로그 코러스.',
  params: [k('rate', 'RATE', 3), k('depth', 'DEPTH', 6)],
  look: { style: 'boss', body: '#7ec8e3', ink: '#14202b', knob: 'boss', title: 'CHORUS', sub: 'CE-2' },
  build(ctx) {
    const input = gainNode(ctx)
    const out = gainNode(ctx)
    const dry = gainNode(ctx, 0.75)
    const delay = ctx.createDelay(0.05)
    delay.delayTime.value = 0.008
    const bbd = biquad(ctx, 'lowpass', 5500, 0.6)
    const wet = gainNode(ctx, 0.75)
    const lfo = lfoSetup(ctx, 'triangle')
    const depth = gainNode(ctx, 0.002)
    lfo.connect(depth).connect(delay.delayTime)
    input.connect(dry).connect(out)
    chain(input, delay, bbd, wet, out)
    return {
      input,
      output: out,
      update(p) {
        setParam(lfo.frequency, expMap(0.15, 3.5, t10(p.rate)), ctx)
        setParam(depth.gain, t10(p.depth) * 0.0035, ctx)
      },
      dispose() {
        lfo.stop()
      },
    }
  },
}

const phase90: ModelDef = {
  id: 'mxr-phase90',
  category: 'mod',
  brand: 'MXR',
  name: 'Phase 90',
  blurb: '노브 하나짜리 페이저. 70년대 록 리프에 자주 들려요.',
  params: [k('speed', 'SPEED', 3)],
  look: { style: 'mxr', body: '#f07c1f', body2: '#d9680f', ink: '#1a1a1a', knob: 'black', logo: 'script', title: 'phase 90', sub: 'MXR' },
  build(ctx) {
    const input = gainNode(ctx)
    const out = gainNode(ctx)
    const dry = gainNode(ctx, 0.6)
    const wet = gainNode(ctx, 0.6)
    const lfo = lfoSetup(ctx, 'triangle')
    const span = gainNode(ctx, 520)
    lfo.connect(span)
    const stages = [0, 1, 2, 3].map(() => {
      const ap = biquad(ctx, 'allpass', 640, 0.5)
      span.connect(ap.frequency)
      return ap
    })
    const fb = gainNode(ctx, 0.25)
    input.connect(dry).connect(out)
    chain(input, ...stages, wet, out)
    stages[3].connect(fb).connect(stages[0])
    return {
      input,
      output: out,
      update(p) {
        setParam(lfo.frequency, expMap(0.08, 7, t10(p.speed)), ctx)
      },
      dispose() {
        lfo.stop()
      },
    }
  },
}

const tr2: ModelDef = {
  id: 'boss-tr2',
  category: 'mod',
  brand: 'BOSS',
  name: 'TR-2 Tremolo',
  blurb: '볼륨이 출렁이는 트레몰로. 서프·빈티지 톤에.',
  params: [k('rate', 'RATE', 5), k('wave', 'WAVE', 2), k('depth', 'DEPTH', 6)],
  look: { style: 'boss', body: '#2f9a6b', ink: '#f2f2f2', knob: 'boss', title: 'TREMOLO', sub: 'TR-2' },
  build(ctx) {
    const input = gainNode(ctx)
    const vca = gainNode(ctx, 1)
    const triOsc = lfoSetup(ctx, 'triangle')
    const sqOsc = lfoSetup(ctx, 'softsquare')
    const triG = gainNode(ctx, 0)
    const sqG = gainNode(ctx, 0)
    triOsc.connect(triG).connect(vca.gain)
    sqOsc.connect(sqG).connect(vca.gain)
    chain(input, vca)
    return {
      input,
      output: vca,
      update(p) {
        const d = t10(p.depth) * 0.5
        const w = t10(p.wave)
        const f = expMap(1, 12, t10(p.rate))
        setParam(triOsc.frequency, f, ctx)
        setParam(sqOsc.frequency, f, ctx)
        setParam(vca.gain, 1 - d, ctx)
        setParam(triG.gain, d * (1 - w), ctx)
        setParam(sqG.gain, d * w * 0.85, ctx)
      },
      dispose() {
        triOsc.stop()
        sqOsc.stop()
      },
    }
  },
}

const flanger: ModelDef = {
  id: 'mxr-m117r',
  category: 'mod',
  brand: 'MXR',
  name: 'M117R Flanger',
  blurb: '제트기 같은 휘감기는 플랜저.',
  params: [k('manual', 'MANUAL', 4), k('width', 'WIDTH', 6), k('speed', 'SPEED', 3), k('regen', 'REGEN', 6)],
  look: { style: 'mxr', body: '#6a2f8e', body2: '#552173', ink: '#f2ecf5', knob: 'black', logo: 'block', title: 'flanger', sub: 'MXR · M117R' },
  build(ctx) {
    const input = gainNode(ctx)
    const out = gainNode(ctx)
    const dry = gainNode(ctx, 0.65)
    const wet = gainNode(ctx, 0.65)
    const d = ctx.createDelay(0.03)
    const fb = gainNode(ctx, 0.5)
    const lfo = lfoSetup(ctx, 'triangle')
    const depth = gainNode(ctx, 0.001)
    lfo.connect(depth).connect(d.delayTime)
    input.connect(dry).connect(out)
    chain(input, d, wet, out)
    d.connect(fb).connect(d)
    return {
      input,
      output: out,
      update(p) {
        const base = expMap(0.0008, 0.008, t10(p.manual))
        setParam(d.delayTime, base, ctx)
        setParam(depth.gain, base * 0.9 * t10(p.width), ctx)
        setParam(lfo.frequency, expMap(0.05, 4, t10(p.speed)), ctx)
        setParam(fb.gain, t10(p.regen) * 0.85, ctx)
      },
      dispose() {
        lfo.stop()
      },
    }
  },
}

function delayBase(ctx: AudioContext, maxTime: number) {
  const input = gainNode(ctx)
  const out = gainNode(ctx)
  input.connect(out)
  const d = ctx.createDelay(maxTime + 0.05)
  const fb = gainNode(ctx, 0.3)
  const wet = gainNode(ctx, 0.4)
  return { input, out, d, fb, wet }
}

const dd3: ModelDef = {
  id: 'boss-dd3',
  category: 'delay',
  brand: 'BOSS',
  name: 'DD-3 Digital Delay',
  blurb: '깨끗하고 또렷한 디지털 딜레이. 탭으로 박자를 맞출 수 있어요.',
  params: [
    k('level', 'E.LEVEL', 4),
    k('feedback', 'F.BACK', 4),
    { id: 'time', label: 'D.TIME', min: 12.5, max: 800, default: 380, step: 1, unit: 'ms', show: (v) => `${Math.round(v)}ms` },
  ],
  look: { style: 'boss', body: '#f3f3f0', ink: '#1b1b1b', knob: 'boss', title: 'DIGITAL DELAY', sub: 'DD-3' },
  build(ctx) {
    const b = delayBase(ctx, 0.8)
    const lp = biquad(ctx, 'lowpass', 11000, 0.6)
    chain(b.input, b.d, lp, b.wet, b.out)
    lp.connect(b.fb).connect(b.d)
    return {
      input: b.input,
      output: b.out,
      update(p) {
        setParam(b.d.delayTime, p.time / 1000, ctx, 0.05)
        setParam(b.fb.gain, t10(p.feedback) * 0.92, ctx)
        setParam(b.wet.gain, t10(p.level) * 0.9, ctx)
      },
    }
  },
}

const carbonCopy: ModelDef = {
  id: 'mxr-carbon-copy',
  category: 'delay',
  brand: 'MXR',
  name: 'Carbon Copy',
  blurb: '반복될수록 어두워지는 따뜻한 아날로그 딜레이.',
  params: [
    k('regen', 'REGEN', 4),
    k('mix', 'MIX', 4),
    { id: 'time', label: 'DELAY', min: 20, max: 600, default: 320, step: 1, unit: 'ms', show: (v) => `${Math.round(v)}ms` },
    { id: 'mod', label: 'MOD', min: 0, max: 1, default: 1, step: 1, kind: 'switch' },
  ],
  look: { style: 'mxr', body: '#1f5a3a', body2: '#164a2f', ink: '#e8efe9', knob: 'black', logo: 'block', title: 'carbon copy', sub: 'MXR · ANALOG DELAY' },
  build(ctx) {
    const b = delayBase(ctx, 0.6)
    const lp = biquad(ctx, 'lowpass', 2400, 0.6)
    const hp = biquad(ctx, 'highpass', 140, 0.6)
    const sat = shaper(ctx, 'soft')
    const pre = gainNode(ctx, 1.6 / CLIP_SPAN)
    const post = gainNode(ctx, 0.62)
    const lfo = lfoSetup(ctx, 'sine')
    lfo.frequency.value = 0.9
    const depth = gainNode(ctx, 0)
    lfo.connect(depth).connect(b.d.delayTime)
    chain(b.input, b.d, lp, hp, b.wet, b.out)
    chain(hp, pre, sat, post, b.fb, b.d)
    return {
      input: b.input,
      output: b.out,
      update(p) {
        setParam(b.d.delayTime, p.time / 1000, ctx, 0.08)
        setParam(b.fb.gain, t10(p.regen) * 0.95, ctx)
        setParam(b.wet.gain, t10(p.mix) * 1.1, ctx)
        setParam(depth.gain, p.mod ? 0.0012 : 0, ctx)
      },
      dispose() {
        lfo.stop()
      },
    }
  },
}

function convolverWithGain(ctx: AudioContext) {
  const conv = ctx.createConvolver()
  conv.normalize = false
  const g = gainNode(ctx, 1)
  conv.connect(g)
  return { conv, g }
}

function irReverb(
  id: string,
  brand: string,
  name: string,
  asset: string,
  look: ModelDef['look'],
  blurb: string,
  mix: number,
): ModelDef {
  return {
    id,
    category: 'reverb',
    brand,
    name,
    blurb,
    asset: 'ir',
    defaultAsset: asset,
    params: [k('mix', 'MIX', mix), k('decay', 'DECAY', 7), k('tone', 'TONE', 6), k('pre', 'PRE-DELAY', 1)],
    look,
    build(ctx) {
      const input = gainNode(ctx)
      const out = gainNode(ctx)
      const dry = gainNode(ctx)
      const pre = ctx.createDelay(0.25)
      const { conv, g } = convolverWithGain(ctx)
      const tone = biquad(ctx, 'lowpass', 6000, 0.6)
      const hp = biquad(ctx, 'highpass', 120, 0.6)
      const wet = gainNode(ctx, 0.3)
      input.connect(dry).connect(out)
      chain(input, pre, conv)
      chain(g, hp, tone, wet, out)
      let source: AudioBuffer | null = null
      let shaped = -1
      let baseGain = 1
      const reshape = (decay: number) => {
        if (!source) return
        const key = Math.round(decay * 20)
        if (key === shaped) return
        shaped = key
        conv.buffer = shapeDecay(ctx, source, t10(decay))
      }
      return {
        input,
        output: out,
        update(p) {
          const m = t10(p.mix)
          setParam(dry.gain, 1 - m * 0.35, ctx)
          setParam(wet.gain, m * 1.4 * baseGain, ctx)
          setParam(tone.frequency, expMap(1500, 14000, t10(p.tone)), ctx)
          setParam(pre.delayTime, t10(p.pre) * 0.2, ctx)
          reshape(p.decay)
        },
        async setAsset(a: AssetData | null, p) {
          if (!a || a.kind !== 'ir') {
            source = null
            conv.buffer = null
            return
          }
          source = a.buffer
          baseGain = dbToGain(irGainDb(a.buffer))
          shaped = -1
          reshape(p.decay)
          this.update(p)
          return { seconds: a.buffer.duration }
        },
      }
    },
  }
}

const plate = irReverb(
  'emt-140',
  'EMT',
  '140 Plate',
  'builtin:ir:plate',
  { style: 'wide', body: '#2c3e50', body2: '#1f2d3a', ink: '#e7edf2', knob: 'cream', logo: 'mono', title: 'EMT 140', sub: 'PLATE REVERBERATION' },
  '스튜디오 플레이트 리버브. 실제 장비에서 뽑은 IR이에요.',
  3,
)

const spring = irReverb(
  'fender-spring',
  'Fender',
  "'63 Spring Reverb",
  'builtin:ir:spring',
  { style: 'wide', body: '#7a5a3a', body2: '#5f4429', ink: '#f2e8d8', knob: 'cream', logo: 'script', title: 'Reverb', sub: 'FENDER SPRING TANK' },
  '찰랑거리는 스프링 리버브. 서프·블루스 클린에.',
  3.5,
)

const irRoom = irReverb(
  'ir-reverb',
  'IR',
  'Reverb (내 IR)',
  '',
  { style: 'wide', body: '#3b3b3b', body2: '#2c2c2c', ink: '#efefef', knob: 'black', logo: 'mono', title: 'IR REVERB', sub: 'LOAD ANY SPACE' },
  'TONE3000이나 내 파일의 공간 IR을 넣는 리버브.',
  3,
)

const volume: ModelDef = {
  id: 'boss-fv500',
  category: 'utility',
  brand: 'BOSS',
  name: 'FV-500 Volume',
  blurb: '볼륨 페달. 볼륨 스웰이나 전체 크기 조절에.',
  params: [k('vol', 'VOLUME', 8)],
  look: { style: 'tall', body: '#26282b', body2: '#1a1b1d', ink: '#e8e8e8', knob: 'black', logo: 'block', title: 'VOLUME', sub: 'FV-500' },
  build(ctx) {
    const g = gainNode(ctx)
    return {
      input: g,
      output: g,
      update(p) {
        const t = t10(p.vol)
        setParam(g.gain, t * t * 1.6, ctx)
      },
    }
  },
}

const loudnessCache = new Map<string, number>()

function namBlock(ctx: AudioContext, svc: Services, opts: { eq: boolean }): DSP {
  const input = gainNode(ctx)
  const trim = gainNode(ctx)
  const post = gainNode(ctx)
  const bass = biquad(ctx, 'lowshelf', 110, 0.7, 0)
  const mid = biquad(ctx, 'peaking', 750, 0.6, 0)
  const treble = biquad(ctx, 'highshelf', 2800, 0.7, 0)
  const presence = biquad(ctx, 'highshelf', 6500, 0.7, 0)
  const level = gainNode(ctx)
  input.connect(trim)
  trim.connect(post)
  if (opts.eq) chain(post, bass, mid, treble, presence, level)
  else post.connect(level)
  let nodeP: Promise<RigNode> | null = null
  let node: RigNode | null = null
  let info: ModelInfo | null = null
  let last: Record<string, number> = {}
  const applyModelParams = () => {
    if (!node || !info) return
    info.params.forEach((mp, i) => node!.setParam(i, Math.min(1, Math.max(0, (last[`m${i}`] ?? mp.default * 10) / 10))))
  }
  return {
    input,
    output: level,
    update(p) {
      last = p
      setParam(trim.gain, dbToGain(((p.gain ?? 5) - 5) * 2.4), ctx)
      if (opts.eq) {
        setParam(bass.gain, ((p.bass ?? 5) - 5) * 2.4, ctx)
        setParam(mid.gain, ((p.mid ?? 5) - 5) * 2.4, ctx)
        setParam(treble.gain, ((p.treble ?? 5) - 5) * 2.4, ctx)
        setParam(presence.gain, ((p.presence ?? 5) - 5) * 2, ctx)
      }
      setParam(level.gain, levelGain(p.master ?? p.level ?? 5, 0), ctx)
      applyModelParams()
    },
    async setAsset(a, p) {
      last = p
      if (!a || a.kind !== 'nam') {
        if (node && info) await node.unload()
        info = null
        return
      }
      if (!nodeP) {
        nodeP = svc.engine().then(async (e) => {
          const n = await e.createNode()
          trim.disconnect()
          trim.connect(n).connect(post)
          return n
        })
      }
      node = await nodeP
      const key = a.ref
      info = await node.load(a.json, { fileName: a.name, loudnessDb: key ? loudnessCache.get(key) : undefined })
      if (key && info.loudnessDb !== undefined && info.loudnessSource === 'estimated') loudnessCache.set(key, info.loudnessDb)
      applyModelParams()
      return { format: info.format, architecture: info.architecture, params: info.params, sampleRate: info.sampleRate }
    },
    dispose() {
      void nodeP?.then((n) => n.dispose())
    },
  }
}

const amp: ModelDef = {
  id: 'nam-amp',
  category: 'amp',
  brand: 'NAM',
  name: 'Amp',
  blurb: '실제 앰프를 녹음해서 학습한 모델(NAM · AIDA-X · Proteus)을 불러와요.',
  asset: 'nam',
  defaultAsset: 'builtin:nam:jcm',
  params: [
    k('gain', 'GAIN'),
    k('bass', 'BASS'),
    k('mid', 'MIDDLE'),
    k('treble', 'TREBLE'),
    k('presence', 'PRESENCE'),
    k('master', 'MASTER'),
  ],
  look: { style: 'wide', body: '#1b1b1b', ink: '#e9e1c8', knob: 'gold', title: 'AMP' },
  build(ctx, svc) {
    return namBlock(ctx, svc, { eq: true })
  },
}

const capture: ModelDef = {
  id: 'nam-capture',
  category: 'capture',
  brand: 'TONE3000',
  name: 'Pedal Capture',
  blurb: '실제 페달을 캡처한 모델(NAM · AIDA-X · Proteus)을 넣는 자리.',
  asset: 'nam',
  params: [k('gain', 'INPUT'), k('level', 'LEVEL')],
  look: { style: 'stomp', body: '#34363a', body2: '#26282b', ink: '#f0f0f0', knob: 'black', logo: 'mono', title: 'CAPTURE', sub: 'NEURAL AMP MODELER' },
  build(ctx, svc) {
    return namBlock(ctx, svc, { eq: false })
  },
}

const cab: ModelDef = {
  id: 'ir-cab',
  category: 'cab',
  brand: 'IR',
  name: 'Cabinet',
  blurb: '실제 캐비닛에 마이크를 대고 뽑은 IR.',
  asset: 'ir',
  defaultAsset: 'builtin:ir:celestion',
  params: [
    { id: 'lowcut', label: 'LOW CUT', min: 20, max: 300, default: 70, step: 1, unit: 'Hz', show: (v) => `${Math.round(v)}Hz` },
    { id: 'highcut', label: 'HIGH CUT', min: 3000, max: 20000, default: 9000, step: 100, unit: 'Hz', show: (v) => `${(v / 1000).toFixed(1)}k` },
    k('level', 'LEVEL'),
  ],
  look: { style: 'wide', body: '#1b1b1b', ink: '#ddd', knob: 'black', title: 'CAB' },
  build(ctx) {
    const input = gainNode(ctx)
    const { conv, g } = convolverWithGain(ctx)
    const dryPass = gainNode(ctx, 1)
    const lc = biquad(ctx, 'highpass', 70, 0.7)
    const hc = biquad(ctx, 'lowpass', 9000, 0.7)
    const level = gainNode(ctx)
    input.connect(dryPass).connect(lc)
    input.connect(conv)
    g.connect(lc)
    chain(lc, hc, level)
    return {
      input,
      output: level,
      update(p) {
        setParam(lc.frequency, p.lowcut, ctx)
        setParam(hc.frequency, p.highcut, ctx)
        setParam(level.gain, levelGain(p.level, 0), ctx)
      },
      async setAsset(a) {
        if (!a || a.kind !== 'ir') {
          conv.buffer = null
          setParam(dryPass.gain, 1, ctx)
          return
        }
        conv.buffer = a.buffer
        setParam(g.gain, dbToGain(irGainDb(a.buffer)), ctx)
        setParam(dryPass.gain, 0, ctx)
        return { seconds: a.buffer.duration }
      },
    }
  },
}

export const MODELS: ModelDef[] = [
  decimator,
  dynaComp,
  cryBaby,
  epBoost,
  klon,
  ts808,
  bd2,
  rat,
  ds1,
  bigMuff,
  fuzzFace,
  b7k,
  ge7,
  geb7,
  ce2,
  phase90,
  flanger,
  tr2,
  dd3,
  carbonCopy,
  plate,
  spring,
  irRoom,
  volume,
  capture,
  amp,
  cab,
]

export const MODEL_BY_ID = new Map(MODELS.map((m) => [m.id, m]))
setLegacyModels(MODEL_BY_ID)
setCabBase(cab)

export function getModel(id: string): ModelDef | undefined {
  return MODEL_BY_ID.get(id) ?? (id.startsWith(PEDAL_PREFIX) ? pedalModel(id) : undefined)
}

export const CATEGORY_LABEL: Record<string, string> = {
  dynamics: '컴프·게이트',
  filter: '와우',
  drive: '드라이브·퍼즈',
  eq: 'EQ',
  mod: '모듈레이션',
  delay: '딜레이',
  reverb: '리버브',
  utility: '볼륨',
  capture: '페달 캡처',
  amp: '앰프',
  cab: '캐비닛',
}

export const PEDAL_MODELS = MODELS.filter((m) => m.category !== 'amp' && m.category !== 'cab')

export function defaultParams(m: ModelDef) {
  return Object.fromEntries(m.params.map((p) => [p.id, p.default]))
}
