// Where each key of an 88-key piano sits, as fractions of the keyboard's width.

export const FIRST = 21
export const LAST = 108
const WHITES = 52
const BLACK = new Set([1, 3, 6, 8, 10])
export const isBlack = (n: number) => BLACK.has(n % 12)
/** White keys below a note. */
const below = (n: number) => {
  let c = 0
  for (let i = FIRST; i < n; i++) if (!isBlack(i)) c++
  return c
}

const BLACK_W = 0.58
/** How far down the black keys reach. */
export const BLACK_H = 0.62

export const KEYS = Array.from({ length: LAST - FIRST + 1 }, (_, i) => {
  const note = FIRST + i
  const black = isBlack(note)
  const left = (below(note) - (black ? BLACK_W / 2 : 0)) / WHITES
  return { note, black, left, width: (black ? BLACK_W : 1) / WHITES }
})

export function keyAt(x: number, y = 1) {
  if (y < BLACK_H) {
    const k = KEYS.find((b) => b.black && x >= b.left && x < b.left + b.width)
    if (k) return k.note
  }
  const i = Math.max(0, Math.min(WHITES - 1, Math.floor(x * WHITES)))
  return KEYS.filter((b) => !b.black)[i].note
}

/** The stretch a range covers. Ranges past the ends of the keyboard stop there. */
export function span(lo: number, hi: number) {
  const a = KEYS[Math.max(FIRST, Math.min(LAST, lo)) - FIRST]
  const b = KEYS[Math.max(FIRST, Math.min(LAST, hi)) - FIRST]
  return { left: a.left, width: b.left + b.width - a.left }
}
