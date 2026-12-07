import { loadRows, type GearRow } from '../audio/catalog'
import type { Tone } from './types'

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean)

const GENERIC = new Set([
  'pedal', 'the', 'mini', 'deluxe', 'overdrive', 'distortion', 'fuzz', 'delay', 'reverb', 'chorus', 'compressor', 'boost', 'drive', 'phaser',
  'flanger', 'tremolo', 'octave', 'wah', 'eq', 'preamp', 'v2', 'v3', 'mk2', 'mkii', 'ii', 'iii', 'bass', 'guitar', 'and', 'of', 'mono', 'stereo',
])

interface Key {
  p: GearRow
  brand: string
  full: string
  codes: string[]
  tokens: string[]
}

let index: Key[] = []

export async function prepareMatch() {
  if (index.length) return
  const rows = await loadRows()
  index = rows.map((p) => {
    const ws = words(p.name)
    const codes = [flat(p.name), ...p.name.split(/[\s/]+/).map(flat)].filter((c) => c.length >= 3 && /\d/.test(c) && /[a-z]/.test(c))
    return { p, brand: flat(p.brand), full: flat(p.name), codes: [...new Set(codes)], tokens: ws.filter((w) => w.length > 2 && !GENERIC.has(w)) }
  })
}

export interface Match {
  tone: Tone
  pedal: GearRow
  score: number
}

export function matchTone(tone: Tone): Match | null {
  const text = `${tone.title} ${(tone.makes ?? []).map((m) => m.name).join(' ')}`
  const t = flat(text)
  const tw = new Set(words(text))
  let best: Match | null = null
  for (const k of index) {
    const brand = k.brand.length >= 3 && t.includes(k.brand)
    let s = 0
    if (k.full.length >= 4 && t.includes(k.full)) s = 10 + k.full.length / 4
    else if (k.codes.some((c) => t.includes(c))) s = brand ? 9 : 7
    else if (k.tokens.length && k.tokens.every((w) => tw.has(w))) s = 5 + k.tokens.length
    if (!s) continue
    if (brand) s += 3
    if (!best || s > best.score) best = { tone, pedal: k.p, score: s }
  }
  return best && best.score >= 8 ? best : null
}
