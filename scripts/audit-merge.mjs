// Merges the partner retry of `rig audit` into the first pass: a control live with another control moved counts as live.
import { readFileSync } from 'node:fs'
const first = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const retry = new Map(JSON.parse(readFileSync(process.argv[3], 'utf8')).flatMap((it) => it.controls.map((c) => [`${it.id}|${c.id}`, c])))
for (const it of first)
  for (const c of it.controls) {
    const r = retry.get(`${it.id}|${c.id}`)
    if (r && (r.verdict === 'live' || (r.verdict === 'near-dead' && c.verdict === 'dead'))) Object.assign(c, { verdict: r.verdict, diff_db: r.diff_db, whole_db: r.whole_db, with: r.with })
  }
process.stdout.write(JSON.stringify(first))
