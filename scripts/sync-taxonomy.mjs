import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const lib = process.env.RIG_LIBRARY ?? join(root, '../rig-library')
const dir = [join(lib, 'incoming'), lib].find((d) => existsSync(join(d, 'taxonomy.json')))
if (!dir) throw new Error(`taxonomy.json not found under ${lib}`)

const tax = JSON.parse(readFileSync(join(dir, 'taxonomy.json'), 'utf8'))
const retagFile = join(dir, 'retag.json')
const retag = existsSync(retagFile) ? JSON.parse(readFileSync(retagFile, 'utf8')) : { pedals: {} }

const out = {
  groups: tax.pedalGroups.map((g) => ({ id: g.id, ko: g.ko, subs: g.subcategories })),
  subs: tax.pedalSubcategories.map((s) => ({ id: s.id, ko: s.ko, group: s.group, legacy: s.legacyCategory, tags: (s.tags ?? []).map((t) => [t.id, t.ko]) })),
  ampVoicings: (tax.ampVoicings ?? []).map((v) => ({ id: v.id, ko: v.ko, instrument: v.instrument })),
  pedals: Object.fromEntries(Object.entries(retag.pedals).map(([id, r]) => [id, [r.subcategory, r.instrument, ...(r.tags ?? [])]])),
}
writeFileSync(join(root, 'src/data/taxonomy.json'), JSON.stringify(out))
console.log(`taxonomy: ${out.subs.length} subcategories, ${Object.keys(out.pedals).length} pedals tagged`)
