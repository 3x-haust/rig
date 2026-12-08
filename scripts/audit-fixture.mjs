// Writes crates/rig-dsp/tests/fixtures/controls.json from an audit run, for the `controls` test: every
// circuit-path pedal (no capture) with the positions of each control the audit found live and, where it
// was live only together with another control, that control's setting.
// node scripts/audit-fixture.mjs <chains.json> <results.json>
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const chains = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const results = new Map(JSON.parse(readFileSync(process.argv[3], 'utf8')).map((it) => [it.id, it]))
const out = resolve(import.meta.dirname, '../crates/rig-dsp/tests/fixtures/controls.json')
const pedals = []
for (const it of chains.items) {
  if (it.kind === 'amp' || it.error) continue
  const blocks = it.base.filter((b) => b.pedal)
  if (blocks.length !== 1 || it.base.length !== 1) continue
  const spec = chains.specs[blocks[0].pedal]
  if (spec.capture) continue
  const res = results.get(it.id)
  const controls = []
  for (const c of it.controls) {
    const r = res?.controls.find((x) => x.id === c.id)
    if (!r || r.verdict !== 'live' || !c.cases.length) continue
    controls.push({ id: c.id, values: c.cases.map((x) => x.value), with: r.with ?? null, pre: c.pre ?? {} })
  }
  if (controls.length) pedals.push({ id: it.id, spec, base: blocks[0].params, controls })
}
writeFileSync(out, JSON.stringify({ pedals }))
console.log(`wrote ${out}: ${pedals.length} pedals, ${pedals.reduce((s, p) => s + p.controls.length, 0)} controls`)
