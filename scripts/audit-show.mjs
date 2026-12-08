// Prints the controls that are not live in `rig audit` results: node scripts/audit-show.mjs results.json [all]
import { readFileSync } from 'node:fs'
const all = process.argv[3] === 'all'
for (const it of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  const cs = it.controls.filter((c) => all || (c.verdict !== 'live' && c.verdict !== 'inert'))
  if (!cs.length) continue
  console.log(`${it.id} [${it.family} ${it.sound}]${it.error ? ' ERROR ' + it.error : ''}`)
  for (const c of cs) console.log(`   ${c.id} ${c.role} ${c.verdict} ${c.diff_db}${c.with ? ' with ' + c.with.join('=') : ''}${c.error ? ' ' + c.error : ''}`)
}
