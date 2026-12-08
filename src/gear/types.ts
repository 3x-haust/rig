export interface ParamDef {
  id: string
  label: string
  min: number
  max: number
  default: number
  step?: number
  kind?: 'knob' | 'switch' | 'mini' | 'slider' | 'treadle' | 'button'
  options?: string[]
  unit?: string
  show?: (v: number) => string
  taper?: 'log'
}
