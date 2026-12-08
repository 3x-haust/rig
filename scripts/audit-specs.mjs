// Builds the chains the app would send for every photo-control pedal and amp, one per control
// position, for the native control audit (`rig audit`). Capture files are fetched into the cache.
// node --experimental-transform-types --import ./scripts/lib/ts-register.mjs scripts/audit-specs.mjs <cache> <out.json>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const cache = resolve(process.argv[2] ?? join(root, 'target/rig-cache/library'))
const out = resolve(process.argv[3] ?? join(root, 'target/audit/chains.json'))
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const rig = process.env.RIG ?? join(root, 'target/release/rig')

globalThis.__rigInvoke = async (cmd, args) => {
  if (cmd !== 'library_fetch') throw new Error(`no ${cmd} in the audit`)
  const dest = join(cache, args.rel)
  if (existsSync(dest)) return dest
  mkdirSync(dirname(dest), { recursive: true })
  for (const url of args.urls) {
    const r = await fetch(url).catch(() => null)
    if (!r?.ok) continue
    writeFileSync(dest, Buffer.from(await r.arrayBuffer()))
    return dest
  }
  throw new Error(`could not fetch ${args.rel}`)
}

const catalog = await import('../src/gear/catalog.ts')
for (const f of readdirSync(join(root, 'src/data/gear'))) for (const p of Object.values(JSON.parse(readFileSync(join(root, 'src/data/gear', f), 'utf8')))) catalog.PEDAL_BY_ID.set(p.id, p)
const { blockParams, defaultSound, defaultValues } = await import('../src/gear/model.ts')
const { ampSound } = await import('../src/model/ops.ts')
const { resolveChain, setLegacyParams } = await import('../src/engine/resolve.ts')
const { inertReason } = await import('../src/engine/roles.ts')
setLegacyParams(JSON.parse(execFileSync(rig, ['legacy-params'], { encoding: 'utf8' })))

const gear = [...catalog.PEDAL_BY_ID.values()].filter((p) => p.controls?.length && (p.kind ?? 'pedal') !== 'cab' && (!only || only.test(p.id)))
gear.sort((a, b) => a.id.localeCompare(b.id))

const NONE = { id: 'none', gear: 'none', on: true, values: {} }
const presetOf = (b, amp) => ({ pre: amp ? [] : [b], amp: amp ? b : NONE, cab: NONE, post: [], volume: 0 })

const specs = {}
function chainOf(b, amp) {
  const r = resolveChain(presetOf(b, amp), 0, 0, {})
  const blocks = [...r.spec.pre, r.spec.amp, ...r.spec.post].filter(Boolean).map((x) => {
    if (x.kind !== 'dsp' || !x.pedal) return x
    const key = JSON.stringify(x.pedal)
    specs[key] ??= { key: `s${Object.keys(specs).length}`, spec: x.pedal }
    return { ...x, pedal: specs[key].key }
  })
  return { blocks, pending: r.pending.filter((id) => id !== 'none'), failed: r.failed }
}


function sweep(d) {
  if (d.step === 1) return Array.from({ length: Math.round(d.max - d.min) + 1 }, (_, i) => d.min + i)
  return [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round((d.min + t * (d.max - d.min)) * 1000) / 1000)
}

const retry = process.env.RETRY ? new Map(JSON.parse(readFileSync(process.env.RETRY, 'utf8')).map((it) => [it.id, new Set(it.controls.filter((c) => c.verdict !== 'live' && c.verdict !== 'inert').map((c) => c.id))])) : null
const SWITCHY = new Set(['switch', 'button', 'footswitch'])

function partners(bp, d, list) {
  const role = bp.roles[d.id] ?? d.id
  const base = role.replace(/_?(freq|time|mix|on)$/, '')
  const suffix = d.id.match(/(_\d+|_[a-z]+\d)$/)?.[1]
  return list
    .filter((o) => o.id !== d.id && !bp.extras.has(o.id) && !inertReason(o.id, bp.roles[o.id] ?? o.id, o.options))
    .filter((o) => {
      const r = bp.roles[o.id] ?? o.id
      return o.step === 1 || SWITCHY.has(bp.controls.get(o.id)?.type) || r === base || r.startsWith(base) || base.startsWith(r) || (suffix && o.id.endsWith(suffix)) || /^(mix|blend|wet|level|dry|depth|feedback|mid|gain|channel|voice|mode|type|input|threshold|amount|sens|rate|time)$/.test(r)
    })
    .slice(0, 16)
}

const ends = (d) => (d.step === 1 && d.max - d.min <= 11 ? sweep(d) : [d.min, d.max])

const items = []
for (const p of gear) {
  if (retry && !retry.get(p.id)?.size) continue
  const amp = p.kind === 'amp'
  const b = { id: 'g', gear: p.id, on: true, values: {}, sound: amp ? ampSound(p.id) : defaultSound(p.id) }
  b.values = defaultValues(b)
  let base = chainOf(b, amp)
  for (let tries = 0; base.pending.length && tries < 1200; tries++) {
    await new Promise((ok) => setTimeout(ok, 50))
    base = chainOf(b, amp)
  }
  const bp = blockParams(b)
  const controls = []
  for (const d of bp.defs) {
    if (bp.extras.has(d.id)) continue
    const c = bp.controls.get(d.id)
    const role = bp.roles[d.id] ?? d.id
    const inert = inertReason(d.id, role, d.options)
    if (inert) {
      controls.push({ id: d.id, label: d.label, role, type: c?.type ?? d.kind ?? 'knob', options: d.options ?? null, default: b.values[d.id], cases: [], inert })
      continue
    }
    if (retry) {
      if (!retry.get(p.id).has(d.id)) continue
      const groups = []
      for (const o of partners(bp, d, bp.defs))
        for (const ov of ends(o)) {
          if (ov === b.values[o.id]) continue
          const vals = { ...b.values, [o.id]: ov }
          groups.push({ with: [o.id, ov], cases: ends(d).map((v) => ({ value: v, blocks: chainOf({ ...b, values: { ...vals, [d.id]: v } }, amp).blocks })) })
        }
      controls.push({ id: d.id, label: d.label, role, type: c?.type ?? d.kind ?? 'knob', options: d.options ?? null, default: b.values[d.id], cases: [], groups })
      continue
    }
    const cases = sweep(d).map((v) => ({ value: v, blocks: chainOf({ ...b, values: { ...b.values, [d.id]: v } }, amp).blocks }))
    controls.push({ id: d.id, label: d.label, role, type: c?.type ?? d.kind ?? 'knob', options: d.options ?? null, default: b.values[d.id], cases })
  }
  const sound = b.sound?.type === 'capture' ? b.sound.id : 'circuit'
  items.push({ id: p.id, name: `${p.brand} ${p.name}`, kind: amp ? 'amp' : 'pedal', category: p.category, family: bp.family, sound, base: base.blocks, error: base.pending.length ? 'capture not loaded' : Object.values(base.failed)[0] ?? null, controls })
  process.stderr.write(`\r${items.length}/${gear.length}`)
}
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify({ specs: Object.fromEntries(Object.values(specs).map((s) => [s.key, s.spec])), items }))
process.stderr.write(`\nwrote ${out}\n`)
