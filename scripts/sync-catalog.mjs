import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SHARDS, shardOf } from '../src/audio/shard.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const data = join(root, 'src/data')
const local = process.env.RIG_LIBRARY ? join(process.env.RIG_LIBRARY, 'catalog.json') : null
const CDN = 'https://cdn.jsdelivr.net/gh/3x-haust/rig-library@cdn-pedals/catalog.json'

const full = local && existsSync(local) ? JSON.parse(readFileSync(local, 'utf8')) : await (await fetch(CDN)).json()
const calFile = join(data, 'calibration-dsp.json')
const cal = existsSync(calFile) ? JSON.parse(readFileSync(calFile, 'utf8')) : {}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== '' && o[k] !== null).map((k) => [k, o[k]]))
const words = (s) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)

const UNSUPPORTED = new Set(['smartamp-wavenet-json'])
const dropped = new Set(full.sounds.filter((s) => UNSUPPORTED.has(s.format)).map((s) => s.id))
for (const g of [...full.pedals, ...full.amps, ...full.cabs]) if (g.captures) g.captures = g.captures.filter((id) => !dropped.has(id))

const sounds = full.sounds.filter((s) => !dropped.has(s.id)).map((s) => {
  const out = pick(s, [
    'id', 'kind', 'gear', 'brand', 'model', 'settings', 'instrument', 'path', 'url', 'manual', 'sampleRate',
    'architecture', 'conditioning', 'pedalId', 'clone', 'license', 'redistributable', 'attribution', 'author',
    'sourceUrl', 'pack', 'bytes',
  ])
  if (!out.pedalId && s.ampId) out.pedalId = `amp:${s.ampId}`
  if (!out.pedalId && s.cabId) out.pedalId = `cab:${s.cabId}`
  return out
})
const usable = sounds.filter((s) => !s.manual && (s.path || s.url))
const byGear = new Map()
for (const s of usable) if (s.pedalId) byGear.set(s.pedalId, [...(byGear.get(s.pedalId) ?? []), s.id])

const rank = (s) => (s.kind === 'nam' ? 10 : 0) + (s.gear === 'amp' ? 5 : 0) + (/lite|nano|feather/i.test(`${s.id}`) ? -2 : 0)
const scored = (list, score) => list.map((s) => [score(s), s]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0] || rank(b[1]) - rank(a[1]))[0]
const best = (list, score) => scored(list, score)?.[1]

const ampOf = new Map(full.amps.map((a) => [a.id, a]))
const ampSounds = usable.filter((s) => (s.gear === 'amp' || s.gear === 'amp+cab' || s.gear === 'bass' || s.gear === 'preamp') && s.kind !== 'ir')
const voicingOfSound = (s) => (s.pedalId?.startsWith('amp:') ? ampOf.get(s.pedalId.slice(4))?.voicing : undefined)
const HINTS = {
  'clean-american': ['fender', 'deluxe', 'twin', 'princeton', 'blackface', 'super'],
  tweed: ['tweed', 'bassman', 'champ', '5e3'],
  'british-chime': ['vox', 'ac30', 'ac15', 'ac10'],
  'british-crunch': ['marshall', 'plexi', 'jcm', 'jtm', 'orange', '800'],
  'hot-rod': ['friedman', 'soldano', 'bogner', 'suhr', 'slo'],
  'high-gain-modern': ['mesa', 'rectifier', '5150', '6505', 'evh', 'diezel', 'engl', 'peavey', 'revv'],
  dumble: ['dumble', 'ods', 'overdrive special'],
  'boutique-clean': ['matchless', 'two rock', 'tone king', 'dr z'],
  'solid-state': ['roland', 'jc', 'jazz chorus'],
  modeling: ['kemper', 'helix', 'line 6'],
  'bass-tube': ['ampeg', 'svt', 'b15'],
  'bass-solid-state': ['gallien', 'ampeg', 'aguilar', 'markbass'],
  'bass-modern': ['darkglass', 'markbass', 'aguilar'],
}

const BUILTIN = {
  'clean-american': 'builtin:nam:deluxe',
  tweed: 'builtin:nam:deluxe',
  'boutique-clean': 'builtin:nam:deluxe',
  'british-chime': 'builtin:nam:ac10',
  'british-crunch': 'builtin:nam:jcm',
  'hot-rod': 'builtin:nam:jcm',
  'high-gain-modern': 'builtin:nam:5153',
  dumble: 'builtin:nam:dumble',
  'solid-state': 'builtin:nam:jc',
  modeling: 'builtin:nam:jcm',
  'bass-tube': 'builtin:nam:ampeg',
  'bass-solid-state': 'builtin:nam:ampeg',
  'bass-modern': 'builtin:nam:ampeg',
}

function altForAmp(a) {
  const hit = altScored(a)
  return hit && hit[0] >= 8 ? hit[1].id : BUILTIN[a.voicing] ?? (a.instrument === 'bass' ? 'builtin:nam:ampeg' : 'builtin:nam:jcm')
}

function altScored(a) {
  const brand = words(a.brand).join(' ')
  const inst = a.instrument === 'bass' ? 'bass' : 'guitar'
  return scored(ampSounds, (s) => {
    if ((s.instrument ?? 'guitar') !== inst) return 0
    const hay = words(`${s.brand} ${s.model} ${s.settings} ${s.id}`).join(' ')
    let v = 0
    if (voicingOfSound(s) === a.voicing) v += 6
    if (brand && words(s.brand).join(' ') === brand) v += 4
    for (const h of HINTS[a.voicing] ?? []) if (hay.includes(h)) v += 2
    for (const w of words(a.name)) if (w.length > 2 && hay.includes(w)) v += 1
    return v
  })
}

const irs = usable.filter((s) => s.gear === 'cab-ir')
function altForCab(c) {
  const brand = words(c.brand).join(' ')
  const spk = words(c.speakerModel)
  const inst = c.instrument === 'bass' ? 'bass' : 'guitar'
  return best(irs, (s) => {
    const hay = words(`${s.brand} ${s.model} ${s.settings} ${s.id}`).join(' ')
    let v = 1
    if (brand && words(s.brand).join(' ') === brand) v += 5
    if (hay.includes(c.speakers.toLowerCase())) v += 4
    for (const w of spk) if (w.length > 2 && hay.includes(w)) v += 1
    if ((s.instrument ?? 'guitar') === inst) v += 3
    else if (inst === 'bass') v -= 3
    return v
  })
}

const gear = []
for (const p of full.pedals)
  gear.push({
    ...pick(p, ['id', 'brand', 'name', 'category', 'subcategory', 'instrument', 'tags', 'widthIn', 'heightIn']),
    px: [p.imageWidthPx, p.imageHeightPx],
    controls: p.controls ?? null,
    dsp: p.dsp,
    captures: p.captures ?? [],
  })

let ampAlt = 0
for (const a of full.amps) {
  const id = `amp:${a.id}`
  const own = [...new Set([...(a.captures ?? []), ...(byGear.get(id) ?? [])])].filter((s) => usable.some((u) => u.id === s && u.kind !== 'ir'))
  const alt = own.length ? undefined : altForAmp(a)
  if (alt) ampAlt++
  gear.push({
    id,
    kind: 'amp',
    brand: a.brand,
    name: a.name,
    category: 'amp-sim',
    subcategory: a.voicing,
    instrument: a.instrument,
    tags: [a.format],
    widthIn: a.widthIn,
    heightIn: a.heightIn,
    px: [a.imageWidthPx, a.imageHeightPx],
    controls: a.controls ?? null,
    dsp: { family: a.instrument === 'bass' ? 'bass-preamp' : 'overdrive-amp', voicing: {} },
    captures: own,
    ...(alt ? { alt } : {}),
  })
}

for (const c of full.cabs) {
  const id = `cab:${c.id}`
  gear.push({
    id,
    kind: 'cab',
    brand: c.brand,
    name: c.name,
    category: 'cab',
    subcategory: c.speakers,
    instrument: c.instrument,
    tags: [c.back].filter(Boolean),
    widthIn: c.widthIn,
    heightIn: c.heightIn,
    px: [c.imageWidthPx, c.imageHeightPx],
    controls: null,
    dsp: { family: 'thru', voicing: {} },
    captures: [],
    alt: altForCab(c)?.id,
    rig: (c.captures ?? []).filter((s) => usable.some((u) => u.id === s)),
  })
}

for (const g of gear) if (typeof cal[g.id] === 'number') g.cal = cal[g.id]

const dir = join(data, 'gear')
if (existsSync(dir)) for (const f of readdirSync(dir)) rmSync(join(dir, f))
mkdirSync(dir, { recursive: true })
const shards = Array.from({ length: SHARDS }, () => ({}))
const core = {}
for (const g of gear) {
  if (!g.kind && g.controls) core[g.id] = g
  else shards[shardOf(g.id)][g.id] = g
}
writeFileSync(join(data, 'gear-core.json'), JSON.stringify(core))
shards.forEach((s, i) => writeFileSync(join(dir, `${String(i).padStart(2, '0')}.json`), JSON.stringify(s)))

const capCount = (g) => g.captures.length
const browse = gear.map((g) => [g.id, g.brand, g.name, g.subcategory ?? g.category, { guitar: 'g', bass: 'b' }[g.instrument ?? 'guitar'] ?? 'x', g.tags?.length ? g.tags : 0, capCount(g), g.controls ? 1 : 0])
writeFileSync(join(data, 'browse.json'), JSON.stringify(browse))

const tax = full.taxonomy
const taxonomy = {
  groups: tax.pedalGroups.map((g) => ({ id: g.id, ko: g.ko, subs: g.subcategories })),
  subs: tax.pedalSubcategories.map((s) => ({ id: s.id, ko: s.ko, group: s.group, legacy: s.legacyCategory, tags: (s.tags ?? []).map((t) => [t.id, t.ko]) })),
  ampVoicings: (tax.ampVoicings ?? []).map((v) => ({ id: v.id, ko: v.ko, instrument: v.instrument })),
  cabTags: (tax.cabTags ?? []).map((t) => [t.id, t.ko]),
}
writeFileSync(join(data, 'taxonomy.json'), JSON.stringify(taxonomy))

const credit = full.pedals[0]?.imageSource?.credit ?? ''
const photoCredits = [...new Set([...full.amps, ...full.cabs].map((g) => g.imageSource?.credit).filter(Boolean))]
const out = { version: full.version, generatedAt: full.generatedAt, cdn: full.cdn, photoCredit: credit, gearCredits: photoCredits, shards: SHARDS, sounds }
writeFileSync(join(data, 'catalog.json'), JSON.stringify(out))
console.log(
  `catalog: ${full.pedals.length} pedals (${dropped.size} sounds in formats rig-engine can't read left out), ${full.amps.length} amps (${full.amps.length - ampAlt} with own captures, ${ampAlt} borrow a similar one), ${full.cabs.length} cabs, ${sounds.length} sounds, ${SHARDS} shards`,
)
