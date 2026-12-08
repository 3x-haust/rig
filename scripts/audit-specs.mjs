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
const { inertReason, selectorsOf, DUAL } = await import('../src/engine/roles.ts')

// A dual pedal's engine is switched on (and the other off) before its knobs are measured, as with channels.
function dualPre(cfg, id) {
  const pre = {}
  const set = (k, on) => k && (k.startsWith('!') ? (pre[k.slice(1)] = on ? 0 : 1) : (pre[k] = on ? 1 : 0))
  if ([cfg.on, cfg.a_on, cfg.order, cfg.select?.id].some((k) => k && k.replace('!', '') === id)) return pre
  if (cfg.select) return pre
  const onlyB = cfg.b.roles?.[id] && cfg.b.roles[id] !== 'util' && cfg.a?.roles?.[id] === 'util'
  const inB = onlyB || (cfg.b.shared !== 'all' && (cfg.b.ids ?? []).includes(id) && !(cfg.b.shared ?? []).includes(id))
  if (inB) {
    set(cfg.a_on, false)
    set(cfg.on, true)
    if (cfg.b.voicing?.dual) Object.assign(pre, dualPre(cfg.b.voicing.dual, id))
  } else {
    set(cfg.on, false)
    set(cfg.a_on, true)
  }
  return pre
}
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
      return o.step === 1 || SWITCHY.has(bp.controls.get(o.id)?.type) || r === base || r.startsWith(base) || base.startsWith(r) || (suffix && o.id.endsWith(suffix)) || /^(mix|blend|wet|level|dry|depth|feedback|mid|gain|channel|voice|mode|type|input|threshold|amount|sens|rate|time|boost)$/.test(r)
    })
    .sort((a, b) => Number(SWITCHY.has(bp.controls.get(b.id)?.type)) - Number(SWITCHY.has(bp.controls.get(a.id)?.type)))
    .slice(0, 20)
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
  const sels = amp ? selectorsOf(p, bp.defs, bp.roles) : []
  const defOf = (id) => bp.defs.find((x) => x.id === id)
  // The channel a control belongs to is selected first, as a player would.
  const selectFor = (id) => {
    const pre = DUAL[p.id] ? dualPre(DUAL[p.id], id) : {}
    for (const sl of sels) {
      const k = sl.groups.findIndex((g) => g.includes(id))
      if (k < 0) continue
      if (sl.buttons) sl.buttons.forEach((bid, i) => (pre[bid] = i === k ? defOf(bid).max : defOf(bid).min))
      else pre[sl.id] = defOf(sl.id).min + k
    }
    return pre
  }
  const selMembers = (id) => sels.filter((sl) => sl.id === id || sl.buttons?.includes(id)).flatMap((sl) => sl.groups.flat()).map(defOf).filter(Boolean)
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
      const pre = selectFor(d.id)
      for (const o of [...selMembers(d.id), ...partners(bp, d, bp.defs)].slice(0, 24))
        for (const ov of ends(o)) {
          if (ov === b.values[o.id]) continue
          const vals = { ...b.values, ...pre, [o.id]: ov }
          groups.push({ with: [o.id, ov], cases: ends(d).map((v) => ({ value: v, blocks: chainOf({ ...b, values: { ...vals, [d.id]: v } }, amp).blocks })) })
        }
      controls.push({ id: d.id, label: d.label, role, type: c?.type ?? d.kind ?? 'knob', options: d.options ?? null, default: b.values[d.id], cases: [], groups, pre })
      continue
    }
    const pre = selectFor(d.id)
    const cases = sweep(d).map((v) => ({ value: v, blocks: chainOf({ ...b, values: { ...b.values, ...pre, [d.id]: v } }, amp).blocks }))
    controls.push({ id: d.id, label: d.label, role, type: c?.type ?? d.kind ?? 'knob', options: d.options ?? null, default: b.values[d.id], cases, pre })
  }
  const sound = b.sound?.type === 'capture' ? b.sound.id : 'circuit'
  items.push({ id: p.id, name: `${p.brand} ${p.name}`, kind: amp ? 'amp' : 'pedal', category: p.category, family: bp.family, sound, base: base.blocks, error: base.pending.length ? 'capture not loaded' : Object.values(base.failed)[0] ?? null, controls })
  process.stderr.write(`\r${items.length}/${gear.length}`)
}
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify({ specs: Object.fromEntries(Object.values(specs).map((s) => [s.key, s.spec])), items }))
process.stderr.write(`\nwrote ${out}\n`)
