export type Instrument = 'guitar' | 'bass' | 'keys'
export type Zone = 'pre' | 'post'
export type Slot = Zone | 'amp' | 'cab'

export type SoundRef =
  | { type: 'circuit' }
  | { type: 'capture'; id: string }
  | { type: 'file'; id: string; name: string; format: string; path: string }
  | { type: 't3k'; toneId: number; modelId: number; title: string; author?: string; authorUrl?: string; url?: string; license?: string; format: string; path?: string; modelUrl: string }

export interface Block {
  beat?: number
  caption?: string
  id: string
  gear: string
  on: boolean
  values: Record<string, number>
  sound?: SoundRef
  ir?: string
}

export interface ReferenceTone {
  bassEq?: boolean
  inputDb: number
  outputDb: number
  bandsDb: number[]
}

export type KeyKind = 'piano' | 'epiano' | 'organ' | 'synth'

/** One keyboard instrument over a range of keys. */
export interface Layer {
  id: string
  kind: KeyKind
  on: boolean
  /** Lowest and highest key, inclusive. */
  lo: number
  hi: number
  transpose: number
  level: number
  pan: number
  /** Whether the sustain pedal holds it. */
  sustain: boolean
  values: Record<string, number>
}

export interface Preset {
  /** Keyboard presets start with these. Their amp and cab are placeholders that never sound. */
  layers?: Layer[]
  referenceTone?: ReferenceTone
  id: string
  name: string
  instrument: Instrument
  pre: Block[]
  amp: Block
  cab: Block
  post: Block[]
  volume: number
  tempo: number
  scenes: (Record<string, boolean> | null)[]
  sceneNames: (string | null)[]
  scene: number | null
  stomps: (string[] | null)[]
  stompNames: (string | null)[]
  momentary: boolean[]
  fav?: boolean
}

export const MAX_PRE = 12
export const MAX_POST = 8
export const MAX_LAYERS = 4
export const BANK = 6
export const USER_SLOTS = 600

export type PresetKey = `u:${number}` | `f:${number}`

export const keyIndex = (k: string) => Number(k.slice(2))
export const isFactory = (k: string) => k.startsWith('f:')

// The first 25 factory keys may still be referenced by older sessions, edits and favorites.
export const FACTORY_OFFSET = 25
export const factoryKey = (i: number) => 'f:' + (FACTORY_OFFSET + i)
/** Where each instrument's stock presets start, and how many there are. */
export const STOCK: Record<Instrument, { at: number; count: number; letter: string }> = {
  guitar: { at: 0, count: BANK, letter: 'G' },
  bass: { at: BANK, count: BANK, letter: 'B' },
  keys: { at: BANK * 2, count: BANK * 3, letter: 'K' },
}
export const isStock = (k: string) => isFactory(k) && keyIndex(k) >= FACTORY_OFFSET && keyIndex(k) < FACTORY_OFFSET + STOCK.keys.at + STOCK.keys.count
export const bankKey = (instrument: Instrument, slot: number) => factoryKey(STOCK[instrument].at + slot)

/** Position of a stock preset within its instrument. */
export function stockSlot(key: string) {
  const index = keyIndex(key) - FACTORY_OFFSET
  const bank = Object.values(STOCK).findLast((b) => index >= b.at) ?? STOCK.guitar
  return { ...bank, slot: index - bank.at }
}

export function presetNo(key: string) {
  if (isStock(key)) {
    const { letter, slot } = stockSlot(key)
    return letter + String(slot + 1).padStart(2, '0')
  }
  const i = keyIndex(key)
  if (isFactory(key)) return `F${i + 1}`
  return `${String(Math.floor(i / BANK) + 1).padStart(2, '0')}-${(i % BANK) + 1}`
}

export const chainOf = (p: Preset) => (p.layers ? stompsOf(p) : [...p.pre, p.amp, p.cab, ...p.post])
export const stompsOf = (p: Preset) => [...p.pre, ...p.post]

export function slotOf(p: Preset, id: string): Slot | null {
  if (!p.layers && p.amp.id === id) return 'amp'
  if (!p.layers && p.cab.id === id) return 'cab'
  if (p.pre.some((b) => b.id === id)) return 'pre'
  if (p.post.some((b) => b.id === id)) return 'post'
  return null
}

export const findBlock = (p: Preset, id: string) => chainOf(p).find((b) => b.id === id)
export const findLayer = (p: Preset, id: string) => p.layers?.find((l) => l.id === id)
/** What is selected when nothing else is. */
export const mainId = (p: Preset) => p.layers?.[0].id ?? p.amp.id
