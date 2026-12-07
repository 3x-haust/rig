import type { RigNode } from 'rig-engine'
import { PEDAL_BY_ID, SOUND_BY_ID, defaultCapture, type CatalogPedal } from './catalog'
import { CAL_TARGET, RoleView, buildFamily, familyOf, isDrive, pedalParams, roleOf, type Family } from './families'
import type { AssetData, Category, DSP, ModelDef, ParamDef, Services } from './types'
import { biquad, chain, clamp, dbToGain, gainNode, setParam } from './util'
import calibration from '../data/calibration.json'

interface Calibration {
  dsp: Record<string, number>
  capture: Record<string, number>
  captureDefault: number
}

const CAL = calibration as Calibration

export const PEDAL_PREFIX = 'p:'

const LEGACY_OF: Record<string, string> = {
  'ibanez-ts808': 'ibanez-ts808',
  'klon-centaur': 'klon-centaur',
  'boss-bd2': 'boss-bd2',
  'proco-rat-2': 'proco-rat2',
  'boss-ds1': 'boss-ds1',
  'ehx-big-muff-box': 'ehx-big-muff',
  'dunlop-ffm1': 'dunlop-fuzz-face',
  'xotic-ep': 'xotic-ep-booster',
  'darkglass-microtubes-b7k': 'darkglass-b7k',
  'mxr-m102': 'mxr-dyna-comp',
  'boss-ge7': 'boss-ge7',
  'boss-geb7': 'boss-geb7',
  'dunlop-gcb95': 'dunlop-crybaby',
  'boss-ce2w': 'boss-ce2',
  'mxr-m101': 'mxr-phase90',
  'boss-tr2': 'boss-tr2',
  'mxr-m117r': 'mxr-m117r',
  'boss-dd3': 'boss-dd3',
  'mxr-m169': 'mxr-carbon-copy',
}

export const PHOTO_OF_LEGACY: Record<string, string> = Object.fromEntries(Object.entries(LEGACY_OF).map(([a, b]) => [b, a]))

const CATEGORY_OF: Record<string, Category> = {
  overdrive: 'drive',
  distortion: 'drive',
  fuzz: 'drive',
  boost: 'drive',
  'bass-preamp': 'drive',
  preamp: 'drive',
  'amp-sim': 'drive',
  compressor: 'dynamics',
  'noise-gate': 'dynamics',
  wah: 'filter',
  filter: 'filter',
  synth: 'filter',
  eq: 'eq',
  chorus: 'mod',
  phaser: 'mod',
  flanger: 'mod',
  tremolo: 'mod',
  vibrato: 'mod',
  octave: 'mod',
  pitch: 'mod',
  delay: 'delay',
  looper: 'delay',
  reverb: 'reverb',
}

let legacyModels: Map<string, ModelDef> | null = null
export const setLegacyModels = (m: Map<string, ModelDef>) => {
  legacyModels = m
}

const bandHz = (label: string) => {
  const m = label.toLowerCase().match(/^([\d.]+)(k?)$/)
  return m ? Math.round(Number(m[1]) * (m[2] ? 1000 : 1)) : 0
}

function legacyTranslator(fam: Family, legacy: ModelDef, params: ParamDef[], roles: Record<string, string>) {
  const view = new RoleView(params, roles)
  const lnames = legacy.params.map((p) => p.id)
  const map = legacy.params.map((lp) => {
    const role = /^b\d$/.test(lp.id) ? `band:${bandHz(lp.label)}` : roleOf(fam, lp.id, lnames)
    return { lp, role }
  })
  return (p: Record<string, number>) => {
    view.values = p
    const out: Record<string, number> = {}
    for (const { lp, role } of map) {
      const d = view.def(role)
      if (!d) {
        out[lp.id] = lp.default
        continue
      }
      if (d.unit === 'dB' && lp.unit === 'dB') out[lp.id] = clamp(view.raw(role, 0), lp.min, lp.max)
      else out[lp.id] = lp.min + view.t(role, 0.5) * (lp.max - lp.min)
      if (lp.step === 1 && lp.max === 1) out[lp.id] = out[lp.id] >= 0.5 ? 1 : 0
    }
    return out
  }
}

interface CaptureChain {
  input: GainNode
  output: GainNode
  node: RigNode | null
  conditioned: Map<string, number>
  soundId?: string
}

function pedalDsp(ctx: BaseAudioContext, svc: Services, p: CatalogPedal, params: ParamDef[], roles: Record<string, string>): DSP {
  const fam = familyOf(p)
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const dspIn = gainNode(ctx, 1)
  const dspOut = gainNode(ctx, dbToGain(CAL.dsp[p.id] ?? 0))
  const capIn = gainNode(ctx, 0)
  const capOut = gainNode(ctx, 0)
  input.connect(dspIn)
  input.connect(capIn)
  dspOut.connect(output)
  capOut.connect(output)

  const legacyId = LEGACY_OF[p.id]
  const legacy = legacyId ? legacyModels?.get(legacyId) : undefined
  const R = new RoleView(params, roles)
  let fdsp: DSP
  let translate: ((p: Record<string, number>) => Record<string, number>) | null = null
  if (legacy) {
    fdsp = legacy.build(ctx as AudioContext, svc)
    translate = legacyTranslator(fam, legacy, params, roles)
  } else {
    fdsp = buildFamily(ctx, svc, p, R)
  }
  dspIn.connect(fdsp.input)
  fdsp.output.connect(dspOut)

  const capView = new RoleView(params, roles)
  const inTrim = gainNode(ctx)
  const tilt = biquad(ctx, 'highshelf', 1800, 0.7, 0)
  const filt = biquad(ctx, 'lowpass', 20000, 0.6)
  const level = gainNode(ctx)
  const capTrim = gainNode(ctx)
  const cap: CaptureChain = { input: inTrim, output: level, node: null, conditioned: new Map() }
  chain(capIn, inTrim)
  chain(tilt, filt, level, capTrim, capOut)
  inTrim.connect(tilt)
  let nodeP: Promise<RigNode> | null = null
  let last: Record<string, number> = {}
  const route = (m: 'dsp' | 'capture') => {
    setParam(dspIn.gain, m === 'dsp' ? 1 : 0, ctx, 0.01)
    setParam(capIn.gain, m === 'capture' ? 1 : 0, ctx, 0.01)
    setParam(capOut.gain, m === 'capture' ? 1 : 0, ctx, 0.01)
    setParam(dspOut.gain, m === 'dsp' ? dbToGain(CAL.dsp[p.id] ?? 0) : 0, ctx, 0.01)
  }

  const updateCapture = (v: Record<string, number>) => {
    capView.values = v
    const node = cap.node
    const used = new Set<string>()
    if (node) {
      for (const [role, i] of cap.conditioned) {
        node.setParam(i, capView.t(role, 0.5))
        used.add(role)
      }
    }
    const g = !used.has('gain') && capView.has('gain') ? (capView.t('gain', 0.5) - 0.5) * 18 : 0
    setParam(inTrim.gain, dbToGain(g), ctx)
    setParam(tilt.gain, !used.has('tone') && capView.has('tone') ? (capView.t('tone', 0.5) - 0.5) * 14 : 0, ctx)
    setParam(filt.frequency, !used.has('filter') && capView.has('filter') ? 14000 * Math.pow(520 / 14000, capView.t('filter', 0.4)) : 20000, ctx)
    const lv = capView.has('level') && !used.has('level') ? 4 * Math.pow(capView.t('level', 0.5), 2) : 1
    setParam(level.gain, lv, ctx)
  }

  const dsp: DSP = {
    input,
    output,
    update(v) {
      last = v
      fdsp.update(translate ? translate(v) : v)
      updateCapture(v)
    },
    async setAsset(a: AssetData | null, v) {
      last = v
      if (!a || a.kind === 'ir') {
        route('dsp')
        if (fdsp.setAsset) return (await fdsp.setAsset(a, translate ? translate(v) : v)) ?? undefined
        return
      }
      if (!nodeP) {
        nodeP = svc.engine().then(async (e) => {
          const n = await e.createNode()
          inTrim.disconnect()
          inTrim.connect(n).connect(tilt)
          return n
        })
      }
      const node = await nodeP
      cap.node = node
      const sound = a.ref?.startsWith('lib:') ? SOUND_BY_ID.get(a.ref.slice(4)) : undefined
      const info = await node.load(a.json, { fileName: a.name })
      cap.conditioned = new Map()
      const names = params.map((x) => x.id)
      info.params.forEach((mp, i) => {
        const nm = (sound?.conditioning?.[i] ?? mp.name).toLowerCase()
        const role = roleOf(fam, nm, names)
        if (capView.has(role)) cap.conditioned.set(role, i)
        else if (role === 'gain' && capView.has('level') && !capView.has('gain')) cap.conditioned.set('level', i)
      })
      cap.soundId = sound?.id
      const trim = sound ? (CAL.capture[sound.id] ?? CAL.captureDefault) : CAL.captureDefault
      setParam(capTrim.gain, dbToGain(trim), ctx)
      updateCapture(last)
      route('capture')
      return { format: info.format, architecture: info.architecture, params: info.params, sampleRate: info.sampleRate }
    },
    dispose() {
      fdsp.dispose?.()
      void nodeP?.then((n) => n.dispose())
    },
  }
  return dsp
}

const cache = new Map<string, ModelDef>()

export function pedalModel(id: string): ModelDef | undefined {
  const hit = cache.get(id)
  if (hit) return hit
  const p = PEDAL_BY_ID.get(id.slice(PEDAL_PREFIX.length))
  if (!p) return undefined
  const { params, roles } = pedalParams(p)
  const cap = defaultCapture(p)
  const def: ModelDef = {
    id,
    category: CATEGORY_OF[p.category] ?? 'utility',
    brand: p.brand,
    name: p.name,
    blurb: '',
    params,
    look: { style: 'stomp', body: '#222', ink: '#eee', knob: 'black' },
    asset: 'nam',
    defaultAsset: cap ? `lib:${cap.id}` : undefined,
    pedal: p,
    build: (ctx, svc) => pedalDsp(ctx, svc, p, params, roles),
  }
  cache.set(id, def)
  return def
}

export function calInfo(p: CatalogPedal) {
  const f = familyOf(p)
  return { family: f, target: CAL_TARGET(f), drive: isDrive(f), legacy: Boolean(LEGACY_OF[p.id]) }
}
