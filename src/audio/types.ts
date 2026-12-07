import type { NamEngine } from 'neural-amp-modeler-wasm/engine'

export type Category =
  | 'dynamics'
  | 'filter'
  | 'drive'
  | 'eq'
  | 'mod'
  | 'delay'
  | 'reverb'
  | 'utility'
  | 'capture'
  | 'amp'
  | 'cab'

export interface ParamDef {
  id: string
  label: string
  min: number
  max: number
  default: number
  step?: number
  kind?: 'knob' | 'switch' | 'mini'
  options?: string[]
  unit?: string
  show?: (v: number) => string
}

export type PedalStyle = 'boss' | 'mxr' | 'stomp' | 'wide' | 'tall'
export type KnobStyle = 'boss' | 'black' | 'cream' | 'chrome' | 'gold' | 'chicken' | 'white' | 'red'

export interface Look {
  style: PedalStyle
  body: string
  body2?: string
  ink: string
  knob: KnobStyle
  plate?: string
  led?: string
  logo?: 'script' | 'block' | 'serif' | 'stencil' | 'mono' | 'italic'
  title?: string
  sub?: string
}

export type AssetKind = 'nam' | 'ir'

export type AssetData = { kind: 'nam'; json: string } | { kind: 'ir'; buffer: AudioBuffer }

export interface AssetInfo {
  slimmable?: boolean
  loudness?: number
  sampleRate?: number
  seconds?: number
}

export interface DSP {
  input: AudioNode
  output: AudioNode
  update(p: Record<string, number>): void
  setAsset?(a: AssetData | null, p: Record<string, number>): Promise<AssetInfo | void>
  dispose?(): void
}

export interface Services {
  nam(): Promise<NamEngine>
  worklets: Promise<void>
}

export interface ModelDef {
  id: string
  category: Category
  brand: string
  name: string
  blurb: string
  params: ParamDef[]
  look: Look
  asset?: AssetKind
  defaultAsset?: string
  build(ctx: AudioContext, svc: Services): DSP
}
