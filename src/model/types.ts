export type Instrument = 'guitar' | 'bass'
export type Zone = 'pre' | 'post'
export type Slot = Zone | 'amp' | 'cab'

export type SoundRef =
  | { type: 'circuit' }
  | { type: 'capture'; id: string }
  | { type: 'file'; id: string; name: string; format: string; path: string }
  | { type: 't3k'; toneId: number; modelId: number; title: string; author?: string; authorUrl?: string; url?: string; license?: string; format: string; path?: string; modelUrl: string }

export interface Block {
  id: string
  gear: string
  on: boolean
  values: Record<string, number>
  sound?: SoundRef
  ir?: string
}

export interface ReferenceTone {
  inputDb: number
  outputDb: number
  bandsDb: number[]
}

export interface Preset {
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
export const BANK = 6
export const USER_SLOTS = 600

export type PresetKey = `u:${number}` | `f:${number}`

export const keyIndex = (k: string) => Number(k.slice(2))
export const isFactory = (k: string) => k.startsWith('f:')

export function presetNo(key: string) {
  const i = keyIndex(key)
  if (isFactory(key)) return `F${i + 1}`
  return `${String(Math.floor(i / BANK) + 1).padStart(2, '0')}-${(i % BANK) + 1}`
}

export const chainOf = (p: Preset) => [...p.pre, p.amp, p.cab, ...p.post]
export const stompsOf = (p: Preset) => [...p.pre, ...p.post]

export function slotOf(p: Preset, id: string): Slot | null {
  if (p.amp.id === id) return 'amp'
  if (p.cab.id === id) return 'cab'
  if (p.pre.some((b) => b.id === id)) return 'pre'
  if (p.post.some((b) => b.id === id)) return 'post'
  return null
}

export const findBlock = (p: Preset, id: string) => chainOf(p).find((b) => b.id === id)
