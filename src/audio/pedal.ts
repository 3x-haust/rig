import type { RigNode } from 'rig-engine'
import { PEDAL_BY_ID, SOUND_BY_ID, defaultCapture, type CatalogPedal } from './catalog'
import { CAL_TARGET, RoleView, buildFamily, familyOf, isDrive, pedalParams, roleOf, shelvesOf, type Family } from './families'
import { Around, type Center } from './around'
import { pick, ranges, snapshotsOf, type Snapshot } from './snapshots'
import { t3kSound } from './t3kreg'
import type { AssetData, Category, DSP, ModelDef, ParamDef, Services } from './types'
import { chain, clamp, dbToGain, gainNode, setParam } from './util'
import calibration from '../data/calibration.json'

interface Calibration {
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
    const role = /^b\d$/.test(lp.id) ? `band:${bandHz(lp.label)}` : roleOf(fam, lp.id, lnames, lp.label, lp.kind === 'switch' ? 'switch' : 'knob')
    return { lp, role }
  })
  const mapped = new Set(map.map((x) => x.role).filter((r) => view.has(r)))
  const fn = (p: Record<string, number>) => {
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
  return { fn, mapped }
}

function withTap(out: Record<string, number>, tap?: number) {
  if (tap && tap > 0 && 'time' in out) out.time = clamp(tap, 20, 800)
  return out
}

const PASSIVE = /^(util|ramp|core_on|boost_on|stage2_on|amb_on|sat_on)$/

interface Slot {
  node: RigNode | null
  idx: number
  gain: GainNode
  trim: GainNode
}

function pedalDsp(ctx: BaseAudioContext, svc: Services, p: CatalogPedal, params: ParamDef[], roles: Record<string, string>): DSP {
  const fam = familyOf(p)
  const input = gainNode(ctx)
  const output = gainNode(ctx)
  const dspIn = gainNode(ctx, 1)
  const dspOut = gainNode(ctx, dbToGain(p.cal ?? 0))
  const capIn = gainNode(ctx, 0)
  const capOut = gainNode(ctx, 0)
  input.connect(dspIn)
  input.connect(capIn)
  dspOut.connect(output)
  capOut.connect(output)

  const legacyId = LEGACY_OF[p.id]
  const legacy = legacyId ? legacyModels?.get(legacyId) : undefined
  const R = new RoleView(params, roles)
  const lt = legacy ? legacyTranslator(fam, legacy, params, roles) : null
  const useLegacy = Boolean(legacy && lt && R.roles().every((r) => PASSIVE.test(r) || lt.mapped.has(r)))
  let fdsp: DSP
  let native: Map<string, 'native' | 'shared'>
  let translate: ((p: Record<string, number>) => Record<string, number>) | null = null
  if (useLegacy && legacy && lt) {
    fdsp = legacy.build(ctx as AudioContext, svc)
    translate = lt.fn
    native = new Map([...lt.mapped].map((r) => [r, 'native' as const]))
  } else {
    const f = buildFamily(ctx, svc, p, R)
    fdsp = f
    native = f.native
  }
  const shelves = shelvesOf(p)
  const aroundD = new Around(ctx, svc, new RoleView(params, roles), { capture: false, driveCore: isDrive(fam) || useLegacy, shelves })
  chain(dspIn, aroundD.input)
  aroundD.coreIn.connect(fdsp.input)
  fdsp.output.connect(aroundD.coreOut)
  aroundD.output.connect(dspOut)
  const dspCenter = (r: string): Center => native.get(r) ?? null

  const aroundC = new Around(ctx, svc, new RoleView(params, roles), { capture: true, driveCore: false, shelves })
  const capTrim = gainNode(ctx)
  chain(capIn, aroundC.input)
  chain(aroundC.output, capTrim, capOut)
  const slots: Slot[] = [0, 1].map(() => {
    const gain = gainNode(ctx, 0)
    const trim = gainNode(ctx)
    chain(trim, gain, aroundC.coreOut)
    return { node: null, idx: -1, gain, trim }
  })
  let snaps: Snapshot[] = []
  let snapRange = new Map<string, [number, number]>()
  let conditioned = new Map<string, number>()
  let gen = 0
  let busy = false
  let last: Record<string, number> = {}
  const capView = new RoleView(params, roles)

  const capCenter = (r: string): Center => {
    if (conditioned.has(r)) return 'native'
    return snapRange.get(r) ?? null
  }
  const route = (m: 'dsp' | 'capture') => {
    setParam(dspIn.gain, m === 'dsp' ? 1 : 0, ctx, 0.01)
    setParam(capIn.gain, m === 'capture' ? 1 : 0, ctx, 0.01)
    setParam(capOut.gain, m === 'capture' ? 1 : 0, ctx, 0.01)
    setParam(dspOut.gain, m === 'dsp' ? dbToGain(p.cal ?? 0) : 0, ctx, 0.01)
  }
  const nodeFor = async (s: Slot) => {
    if (s.node) return s.node
    const e = await svc.engine()
    const n = await e.createNode()
    aroundC.coreIn.connect(n)
    n.connect(s.trim)
    s.node = n
    return n
  }
  const trimOf = (id?: string) => dbToGain(id ? (CAL.capture[id] ?? CAL.captureDefault) : CAL.captureDefault)
  const target = () => (snaps.length > 1 ? pick(snaps, (r) => capView.t(r, 0.5)) : { a: 0, b: 0, w: 0 })
  const fade = () => {
    const { a, b, w } = target()
    for (const s of slots) {
      const g = s.idx === a ? Math.cos((w * Math.PI) / 2) + (a === b ? Math.sin((w * Math.PI) / 2) : 0) : s.idx === b ? Math.sin((w * Math.PI) / 2) : 0
      setParam(s.gain.gain, s.idx >= 0 ? g : 0, ctx, 0.03)
    }
  }
  const reconcile = async () => {
    if (busy || snaps.length < 2 || !svc.nam) return
    busy = true
    try {
      for (let guard = 0; guard < 4; guard++) {
        const my = gen
        const { a, b, w } = target()
        const need = w > 0.02 && b !== a ? [a, b] : [a]
        const missing = need.find((i) => !slots.some((s) => s.idx === i))
        if (missing === undefined) break
        const free = slots.find((s) => !need.includes(s.idx)) ?? slots[1]
        const data = await svc.nam(snaps[missing].sound.ref ?? `lib:${snaps[missing].sound.id}`)
        if (my !== gen || data.kind !== 'nam') break
        const node = await nodeFor(free)
        setParam(free.gain.gain, 0, ctx, 0.01)
        free.idx = -1
        await node.load(data.json, { fileName: data.name })
        if (my !== gen) break
        free.idx = missing
        setParam(free.trim.gain, trimOf(snaps[missing].sound.id), ctx, 0.01)
        fade()
      }
    } finally {
      busy = false
    }
  }

  const updateCapture = (v: Record<string, number>) => {
    capView.values = v
    const node = slots[0].node
    if (node && conditioned.size) for (const [role, i] of conditioned) node.setParam(i, capView.t(role, 0.5))
    aroundC.update(v, capCenter)
    if (snaps.length > 1) {
      fade()
      void reconcile()
    }
  }

  const dsp: DSP = {
    input,
    output,
    update(v) {
      last = v
      fdsp.update(translate ? withTap(translate(v), v.tap_ms) : v)
      aroundD.update(v, dspCenter)
      updateCapture(v)
    },
    async setAsset(a: AssetData | null, v) {
      last = v
      gen++
      if (!a || a.kind === 'ir') {
        route('dsp')
        aroundD.update(v, dspCenter)
        if (fdsp.setAsset) return (await fdsp.setAsset(a, translate ? translate(v) : v)) ?? undefined
        return
      }
      const my = gen
      const sound = a.ref?.startsWith('lib:') ? SOUND_BY_ID.get(a.ref.slice(4)) : a.ref?.startsWith('t3k:') ? t3kSound(a.ref) : undefined
      const s0 = slots[0]
      const node = await nodeFor(s0)
      for (const s of slots) {
        s.idx = -1
        setParam(s.gain.gain, 0, ctx, 0.01)
      }
      const info = await node.load(a.json, { fileName: a.name })
      if (my !== gen) return
      aroundC.setCoreLatency((info.latencySamples ?? 0) / ctx.sampleRate)
      conditioned = new Map()
      const names = params.map((x) => x.id)
      info.params.forEach((mp, i) => {
        const nm = (sound?.conditioning?.[i] ?? mp.name).toLowerCase()
        const role = roleOf(fam, nm, names)
        if (capView.has(role)) conditioned.set(role, i)
        else if (role === 'gain' && capView.has('level') && !capView.has('gain')) conditioned.set('level', i)
      })
      snaps = sound && sound.pedalId === p.id ? snapshotsOf(p, sound) : []
      if (!svc.nam && snaps.length > 1) snaps = snaps.filter((x) => x.sound.id === sound!.id)
      snapRange = ranges(snaps)
      for (const r of conditioned.keys()) snapRange.delete(r)
      const idx = Math.max(0, snaps.findIndex((x) => x.sound.id === sound?.id))
      s0.idx = snaps.length ? idx : 0
      setParam(s0.trim.gain, trimOf(sound?.id ?? a.ref), ctx, 0.01)
      setParam(s0.gain.gain, 1, ctx, 0.01)
      updateCapture(last)
      route('capture')
      const set = snaps.length > 1 ? ` · ${snaps.length} settings` : ''
      return { format: info.format, architecture: `${info.architecture ?? ''}${set}`, params: info.params, sampleRate: info.sampleRate, latency: info.latencySamples ?? 0 }
    },
    dispose() {
      fdsp.dispose?.()
      aroundD.dispose()
      aroundC.dispose()
      for (const s of slots) s.node?.dispose()
    },
  }
  return dsp
}

const cache = new Map<string, ModelDef>()

let cabBase: ModelDef | undefined
export const setCabBase = (m: ModelDef) => (cabBase = m)

export function pedalModel(id: string): ModelDef | undefined {
  const hit = cache.get(id)
  if (hit) return hit
  const p = PEDAL_BY_ID.get(id.slice(PEDAL_PREFIX.length))
  if (!p) return undefined
  if (p.kind === 'cab' && cabBase) {
    const def: ModelDef = { ...cabBase, id, brand: p.brand, name: p.name, defaultAsset: p.alt ? `lib:${p.alt}` : cabBase.defaultAsset, pedal: p }
    cache.set(id, def)
    return def
  }
  const { params, roles } = pedalParams(p)
  const cap = defaultCapture(p)
  const def: ModelDef = {
    id,
    category: p.kind === 'amp' ? 'amp' : (CATEGORY_OF[p.category] ?? 'utility'),
    brand: p.brand,
    name: p.name,
    blurb: '',
    params,
    look: { style: 'stomp', body: '#222', ink: '#eee', knob: 'black' },
    asset: 'nam',
    defaultAsset: cap ? `lib:${cap.id}` : p.alt?.startsWith('builtin:') ? p.alt : undefined,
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
