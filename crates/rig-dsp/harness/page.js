// Runs inside headless Chrome, served by Vite from the app source. Builds pedal specs, picks cases, renders them offline.
import { PEDAL_BY_ID, ensureGear } from '/src/audio/catalog.ts'
import { familyOf, pedalParams, roleOf, RoleView, shelvesOf } from '/src/audio/families.ts'
import { MODEL_BY_ID, getModel, defaultParams } from '/src/audio/models.ts'
import * as lib from '/src/audio/library.ts'
import { loadWorklets, clipNode, compressor, makeLimiter, gainNode } from '/src/audio/util.ts'
import { RigEngine, irGainDb } from '/node_modules/rig-engine/dist/index.js'

export const LEGACY_OF = {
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

const PASSIVE = /^(util|ramp|core_on|boost_on|stage2_on|amb_on|sat_on)$/

const bandHz = (label) => {
  const m = label.toLowerCase().match(/^([\d.]+)(k?)$/)
  return m ? Math.round(Number(m[1]) * (m[2] ? 1000 : 1)) : 0
}

function legacyRoles(fam, legacy, params, roles) {
  const view = new RoleView(params, roles)
  const lnames = legacy.params.map((p) => p.id)
  const map = legacy.params.map((lp) => [lp.id, /^b\d$/.test(lp.id) ? `band:${bandHz(lp.label)}` : roleOf(fam, lp.id, lnames, lp.label, lp.kind === 'switch' ? 'switch' : 'knob')])
  const mapped = new Set(map.map(([, r]) => r).filter((r) => view.has(r)))
  return view.roles().every((r) => PASSIVE.test(r) || mapped.has(r)) ? Object.fromEntries(map) : null
}

export function pedalSpec(p) {
  const family = familyOf(p)
  const { params, roles } = pedalParams(p)
  const legacyId = LEGACY_OF[p.id]
  const legacy = legacyId && MODEL_BY_ID.get(legacyId)
  const lroles = legacy ? legacyRoles(family, legacy, params, roles) : null
  return {
    id: p.id,
    name: p.name,
    family,
    kind: p.kind ?? 'pedal',
    category: p.category,
    voicing: p.dsp.voicing,
    params: params.map(({ show, ...d }) => d),
    roles,
    legacy: lroles ? { model: legacyId, roles: lroles } : null,
    cal: p.cal ?? 0,
    shelves: shelvesOf(p),
  }
}

const PEDALS = [
  'ibanez-ts808', 'ibanez-ts9dx', 'boss-sd1',
  'klon-centaur', 'analogman-king-of-tone', 'fulltone-full-drive-fd-3', 'wampler-paisley',
  'boss-bd2', 'fulltone-ocd', 'tech21-sansamp-gt2', 'keeley-dm-drive',
  'proco-rat-2', 'boss-ds1', 'mxr-m116', 'boss-mt2',
  'dunlop-ffm1', 'analogman-sunface', 'mxr-m103', 'boss-tb2w',
  'ehx-big-muff-box', 'ehx-op-amp', 'darkglass-dfz',
  'xotic-ep', 'analogman-beano-boost', 'tc-spark-booster',
  'darkglass-microtubes-b7k', 'tech21-sansamp-bass-driver', 'origin-bassrig-64', 'ampeg-classic-analog-bass-preamp',
  'mxr-m102', 'ua-1176', 'origin-cali76-bass', 'boss-cs3', 'keeley-compressor-plus',
  'boss-ns2', 'mxr-m135',
  'dunlop-gcb95', 'dunlop-535q', 'mxr-m82', 'ehx-micro-q-tron',
  'boss-ge7', 'boss-geb7', 'mxr-m108-black',
  'boss-ce2w', 'ehx-small-clone', 'walrus-julia', 'strymon-ola',
  'mxr-m117r', 'boss-bf3',
  'mxr-m101', 'boss-ph3', 'mxr-m290',
  'dunlop-uv1', 'fulltone-mdv', 'boss-vb2w',
  'boss-tr2', 'walrus-monument', 'fulltone-supa-trem',
  'boss-dd3', 'boss-dd7', 'strymon-dig', 'tc-flashback2',
  'mxr-m169', 'strymon-brigadier', 'ehx-memory-boy',
  'boss-re2', 'strymon-elcap', 'strymon-deco',
  'catalinbread-topanga', 'boss-rv6', 'strymon-bluesky', 'tc-hof2-mini', 'strymon-cloudburst', 'catalinbread-talisman',
  'boss-oc5', 'ehx-micro-pog', 'digitech-whammy', 'boss-ps6', 'aguilar-octamizer',
  'dunlop-dvp3',
  'tc-ditto',
  'a3-groovim-808', 'neunaber-seraphim-v2', 'diamond-counterpoint', 'behringer-eq700',
]

const MAIN = ['gain', 'tone', 'level', 'filter', 'blend', 'time', 'feedback', 'mix', 'rate', 'depth', 'decay', 'amount', 'threshold', 'position', 'q', 'wet', 'dry', 'up', 'down', 'sens', 'manual', 'attack', 'release', 'ratio', 'pitch', 'input', 'bass', 'treble', 'mid', 'hpf']
const SECTION = /^(util|core_on|boost_on|stage2_on|amb_on|sat_on)$/
const TIMEFAM = /^(delay-|reverb|chorus|flanger|phaser|vibe|tremolo|octave)/
const MODFAM = /^(chorus|flanger|phaser|vibe|tremolo|delay-tape)$/
const safe = (s) => s.replace(/[^a-zA-Z0-9_.~-]+/g, '_')

function signalsFor(fam, roles) {
  const long = TIMEFAM.test(fam) || Object.values(roles).some((r) => /^(time|echo_time|feedback|decay|pre)$/.test(r))
  return [long ? 'imp_long' : 'imp', 'sines', 'sweep', 'di', ...(MODFAM.test(fam) ? ['mod'] : [])]
}

function pedalCases(spec) {
  const { params, roles } = spec
  const base = Object.fromEntries(params.map((d) => [d.id, d.default]))
  const cont = params.filter((d) => d.step !== 1 && !SECTION.test(roles[d.id]))
  const byRole = (r) => cont.find((d) => roles[d.id] === r)
  const mains = MAIN.map(byRole).filter(Boolean)
  const A = mains[0] ?? cont[0]
  const B = mains.find((d) => d !== A)
  const sw = params.find((d) => d.step === 1 && !SECTION.test(roles[d.id]) && d.max > d.min)
  const legacy = Boolean(LEGACY_OF[spec.id])
  const out = [['default', {}]]
  if (A) out.push([`${roles[A.id]}-max`, { [A.id]: A.max }])
  if (sw) {
    const v = sw.default !== sw.max ? sw.max : sw.min
    out.push([`${roles[sw.id]}-${v}`, { [sw.id]: v }])
  } else if (A && !legacy) out.push([`${roles[A.id]}-min`, { [A.id]: A.min }])
  if (legacy && A) out.push([`${roles[A.id]}-min`, { [A.id]: A.min }])
  if (legacy && B) out.push([`${roles[B.id]}-max`, { [B.id]: B.max }])
  const manual = byRole('manual')
  if (spec.family === 'flanger' && manual) {
    const depth = byRole('depth')
    out.push(['manual-min-static', { [manual.id]: manual.min, ...(depth ? { [depth.id]: depth.min } : {}) }])
  }
  if (spec.family === 'octave')
    for (const r of ['up', 'down'].map(byRole).filter(Boolean)) if (r.default < r.max) out.push([`${roles[r.id]}-max`, { [r.id]: r.max }])
  const signals = signalsFor(spec.family, roles)
  const seen = new Set()
  return out
    .map(([v, o]) => ({ id: safe(`${spec.id}~${v}`), type: 'pedal', pedal: spec.id, family: spec.family, values: { ...base, ...o }, signals }))
    .filter((c) => !seen.has(c.id) && seen.add(c.id))
}

const MODEL_SKIP = new Set(['nam-amp', 'nam-capture', 'ir-cab', 'ir-reverb'])
const MODEL_SIG = { delay: 'imp_long', reverb: 'imp_long', mod: 'imp_long' }

function modelCases() {
  const out = []
  for (const m of MODEL_BY_ID.values()) {
    if (MODEL_SKIP.has(m.id)) continue
    const base = defaultParams(m)
    const sig = [MODEL_SIG[m.category] ?? 'imp', 'sines', 'sweep', 'di', ...(m.category === 'mod' ? ['mod'] : [])]
    const vars = [['default', {}]]
    if (m.category === 'reverb' || m.id === 'isp-decimator' || m.id === 'boss-fv500') {
      const d = m.params.find((x) => /decay|thr|vol/.test(x.id)) ?? m.params[0]
      vars.push([`${d.id}-max`, { [d.id]: d.max }])
    }
    for (const [v, o] of vars) out.push({ id: safe(`model.${m.id}~${v}`), type: 'model', model: m.id, family: `legacy:${m.category}`, values: { ...base, ...o }, signals: sig })
  }
  return out
}

function workletCases() {
  const sig = ['imp', 'sines', 'sweep', 'di']
  const out = []
  for (const shape of ['soft', 'hard', 'germanium', 'asym', 'tube', 'boost'])
    for (const k of [1, 10, 100]) out.push({ id: `worklet.clip.${shape}.${k}`, type: 'worklet', worklet: 'clip', family: 'worklet', params: { shape, pre: k / 24 }, values: {}, signals: sig })
  const comps = [
    { threshold: -30, knee: 6, ratio: 4, attack: 0.003, release: 0.25 },
    { threshold: -20, knee: 0, ratio: 20, attack: 0, release: 0.08 },
    { threshold: -40, knee: 30, ratio: 12, attack: 0.02, release: 1 },
  ]
  comps.forEach((p, i) => out.push({ id: `worklet.comp.${i}`, type: 'worklet', worklet: 'comp', family: 'worklet', params: p, values: {}, signals: sig }))
  ;[{ threshold: -50, release: 0.1 }, { threshold: -30, release: 0.02 }].forEach((p, i) => out.push({ id: `worklet.gate.${i}`, type: 'worklet', worklet: 'gate', family: 'worklet', params: p, values: {}, signals: sig }))
  out.push({ id: 'worklet.limiter', type: 'worklet', worklet: 'limiter', family: 'worklet', params: { threshold: -2, knee: 0, ratio: 20, attack: 0, release: 0.08 }, values: {}, signals: sig })
  return out
}

export async function planCases() {
  await ensureGear(PEDALS)
  const specs = {}
  const cases = []
  const missing = []
  for (const id of PEDALS) {
    const p = PEDAL_BY_ID.get(id)
    if (!p) {
      missing.push(id)
      continue
    }
    const spec = pedalSpec(p)
    specs[id] = spec
    cases.push(...pedalCases(spec))
  }
  cases.push(...modelCases(), ...workletCases())
  return { cases, specs, missing }
}

const SIG = {}

export function setSignal(name, b64) {
  const bin = atob(b64)
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  SIG[name] = new Float32Array(u.buffer)
}

function toB64(f32) {
  const u = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000))
  return btoa(s)
}

const refs = new Map([...lib.BUILTIN, ...lib.LIBRARY].map((r) => [r.id, r]))

function boostCurve() {
  const n = 4096
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) c[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * 1.4) / Math.tanh(1.4)
  return c
}

async function settle(pending) {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 0))
    const list = [...pending]
    if (!list.length) break
    await Promise.allSettled(list)
  }
  await new Promise((r) => setTimeout(r, 0))
}

async function build(c, ctx, svc) {
  if (c.type === 'worklet') {
    const input = gainNode(ctx)
    const p = c.params
    let out
    if (c.worklet === 'clip') {
      const pre = gainNode(ctx, p.pre)
      const node = p.shape === 'boost' ? clipNode(ctx, boostCurve(), 'boost') : clipNode(ctx, p.shape)
      input.connect(pre).connect(node)
      out = node
    } else if (c.worklet === 'comp' || c.worklet === 'limiter') {
      const node = c.worklet === 'limiter' ? makeLimiter(ctx) : compressor(ctx)
      for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) node[k].value = p[k]
      input.connect(node)
      out = node
    } else {
      const node = new AudioWorkletNode(ctx, 'rig-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], parameterData: { threshold: p.threshold, release: p.release } })
      input.connect(node)
      out = node
    }
    return { input, output: out }
  }
  if (c.type === 'model') {
    const m = getModel(c.model)
    const dsp = m.build(ctx, svc)
    dsp.update(c.values)
    if (dsp.setAsset && m.defaultAsset && m.asset === 'ir') {
      const a = await lib.loadAsset(ctx, refs.get(m.defaultAsset))
      await dsp.setAsset(a, c.values)
    }
    dsp.update(c.values)
    return dsp
  }
  await ensureGear([c.pedal])
  const m = getModel('p:' + c.pedal)
  const dsp = m.build(ctx, svc)
  dsp.update(c.values)
  if (dsp.setAsset) await dsp.setAsset(null, c.values)
  dsp.update(c.values)
  return dsp
}

export async function renderCase(c) {
  const out = {}
  const errors = []
  for (const s of c.signals) {
    const x = SIG[s]
    const ctx = new OfflineAudioContext(2, x.length, 48000)
    const pending = new Set()
    const track = (p) => {
      pending.add(p)
      p.finally(() => pending.delete(p)).catch(() => undefined)
      return p
    }
    const svc = {
      engine: () => RigEngine.attach(ctx),
      worklets: loadWorklets(ctx),
      ir: (id) =>
        track(
          lib.loadAsset(ctx, refs.get(id)).then((a) => a.buffer).catch((e) => {
            errors.push(`ir ${id}: ${e}`)
            throw e
          }),
        ),
    }
    await svc.worklets
    const dsp = await build(c, ctx, svc)
    await settle(pending)
    if (c.type !== 'worklet') dsp.update(c.values)
    await settle(pending)
    const buf = ctx.createBuffer(1, x.length, 48000)
    buf.getChannelData(0).set(x)
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(dsp.input)
    dsp.output.connect(ctx.destination)
    src.start(0)
    const r = await ctx.startRendering()
    const y = new Float32Array(2 * x.length)
    y.set(r.getChannelData(0), 0)
    y.set(r.numberOfChannels > 1 ? r.getChannelData(1) : r.getChannelData(0), x.length)
    dsp.dispose?.()
    out[s] = toB64(y)
  }
  return { out, errors }
}

export const REVERB_IRS = { spring: 'builtin:ir:spring', plate: 'builtin:ir:plate', room: 'lib:ir-voxengo-nice-drum-room', hall: 'lib:ir-voxengo-large-wide-echo-hall', star: 'lib:ir-voxengo-on-a-star' }

export async function irData() {
  const ctx = new OfflineAudioContext(1, 48000, 48000)
  const out = {}
  for (const [name, id] of Object.entries(REVERB_IRS)) {
    const a = await lib.loadAsset(ctx, refs.get(id))
    const b = a.buffer
    const mono = new Float32Array(b.length)
    for (let c = 0; c < b.numberOfChannels; c++) {
      const d = b.getChannelData(c)
      for (let i = 0; i < d.length; i++) mono[i] += d[i] / b.numberOfChannels
    }
    out[name] = { id, sampleRate: b.sampleRate, channels: b.numberOfChannels, seconds: b.duration, gainDb: irGainDb(b), data: toB64(mono) }
  }
  return out
}
