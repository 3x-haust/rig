import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const local = process.env.RIG_LIBRARY ? join(process.env.RIG_LIBRARY, 'catalog.json') : null
const CDN = 'https://cdn.jsdelivr.net/gh/3x-haust/rig-library@cdn-pedals/catalog.json'

const full = local && existsSync(local) ? JSON.parse(readFileSync(local, 'utf8')) : await (await fetch(CDN)).json()

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== '').map((k) => [k, o[k]]))

const pedals = full.pedals.map((p) => ({
  ...pick(p, ['id', 'brand', 'name', 'category', 'subcategory', 'instrument', 'tags', 'widthIn', 'heightIn']),
  px: [p.imageWidthPx, p.imageHeightPx],
  controls: p.controls,
  dsp: p.dsp,
  captures: p.captures,
}))

const sounds = full.sounds.map((s) =>
  pick(s, [
    'id', 'kind', 'gear', 'brand', 'model', 'settings', 'instrument', 'path', 'url', 'manual', 'sampleRate',
    'architecture', 'conditioning', 'pedalId', 'clone', 'license', 'redistributable', 'attribution', 'author',
    'sourceUrl', 'pack', 'bytes',
  ]),
)

const credit = full.pedals[0]?.imageSource?.credit ?? ''
const out = { version: full.version, generatedAt: full.generatedAt, cdn: full.cdn, photoCredit: credit, pedals, sounds }
writeFileSync(join(root, 'src/data/catalog.json'), JSON.stringify(out))
console.log(`catalog: ${pedals.length} pedals, ${sounds.length} sounds`)
