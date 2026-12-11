import layouts from '../data/cab-speakers.json'
import type { CatalogPedal } from './catalog'
import type { ParamDef } from './types'
import type { Block } from '../model/types'

export interface Speaker {
  x: number
  y: number
  r: number
}

type Layout = { box?: number[]; grid?: number[] }

const CONE = 0.46

export function cabSpeakers(p: CatalogPedal): Speaker[] {
  const [W, H] = p.px
  const a: Layout = (layouts as Record<string, Layout>)[p.id.replace(/^cab:/, '')] ?? {}
  const [x0, y0, x1, y1] = a.box ?? [0.06, 0.06, 0.94, 0.94]
  const m = /^(\d+)x(\d+)/.exec(p.subcategory ?? '')
  const n = m ? Number(m[1]) : 1
  const inch = m ? Number(m[2]) : 12
  let [c, r] = a.grid ?? [1, 1]
  if (!a.grid) {
    if (n === 2) [c, r] = (x1 - x0) * W >= (y1 - y0) * H ? [2, 1] : [1, 2]
    else if (n === 4) [c, r] = [2, 2]
    else if (n === 8) [c, r] = [2, 4]
    else if (n > 1) [c, r] = [1, n]
  }
  const cw = ((x1 - x0) * W) / c
  const ch = ((y1 - y0) * H) / r
  const rad = Math.min(Math.min(cw, ch) * CONE, (inch * CONE * W) / p.widthIn) / W
  const out: Speaker[] = []
  for (let j = 0; j < r; j++)
    for (let i = 0; i < c; i++) out.push({ x: x0 + (cw * (i + 0.5)) / W, y: y0 + (ch * (j + 0.5)) / H, r: rad })
  return out
}

export function micSpot(pct: number) {
  if (pct < 12) return '캡 중앙'
  if (pct < 30) return '캡 가장자리'
  if (pct < 70) return '콘'
  return '콘 바깥쪽'
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

export function micState(block: Block, count: number) {
  const v = block.values
  const x = v.micX ?? 0
  return {
    spk: clamp(Math.round(v.micSpk ?? 0), 0, Math.max(0, count - 1)),
    pct: clamp(Math.abs(x), 0, 100),
    dir: v.micDir ?? (x < 0 ? 180 : 0),
    cm: clamp(v.micCm ?? 2, 2, 30),
    angle: clamp(v.micAngle ?? 0, 0, 60),
  }
}

export const MIC_PARAMS: ParamDef[] = [
  { id: 'micCm', label: '거리', min: 2, max: 30, default: 2, step: 0.5, show: (v) => `${Number(v.toFixed(1))} cm` },
  { id: 'micAngle', label: '각도', min: 0, max: 60, default: 0, step: 1, show: (v) => `${Math.round(v)}°` },
]

export function micValue(block: Block, id: string) {
  const m = micState(block, 1)
  return id === 'micCm' ? m.cm : m.angle
}
