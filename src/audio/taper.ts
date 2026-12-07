import { clamp } from './util'

export type Taper = 'A' | 'B' | 'C'

const base = (mid: number) => {
  const s = 1 / clamp(mid, 0.01, 0.49) - 1
  return s * s
}

export function taper(t: number, kind: Taper = 'A', mid = 0.15) {
  const x = clamp(t, 0, 1)
  if (kind === 'B') return x
  const b = base(mid)
  const a = (u: number) => (Math.pow(b, u) - 1) / (b - 1)
  return kind === 'A' ? a(x) : 1 - a(1 - x)
}

export const LEVEL_MID = 0.18

export const levelTaper = (t: number) => taper(t, 'A', LEVEL_MID) / LEVEL_MID

export function opampGain(t: number, rMin: number, rPot: number, rGround: number, kind: Taper = 'A', mid = 0.15) {
  return 1 + (rMin + rPot * taper(t, kind, mid)) / rGround
}

export const rcCorner = (r: number, c: number) => 1 / (2 * Math.PI * r * c)
