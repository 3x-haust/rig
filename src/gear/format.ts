import type { ParamDef } from './types'
import { clamp } from './util'

export const isStepped = (d: ParamDef) => d.step === 1 && (d.max - d.min) <= 24 && (Boolean(d.options?.length) || d.kind === 'switch' || d.kind === 'button' || d.max - d.min <= 12)

export function toT(d: ParamDef, v: number) {
  if (d.taper === 'log' && d.min > 0) return clamp(Math.log(v / d.min) / Math.log(d.max / d.min), 0, 1)
  return clamp((v - d.min) / (d.max - d.min || 1), 0, 1)
}

export function fromT(d: ParamDef, t: number) {
  const x = clamp(t, 0, 1)
  const v = d.taper === 'log' && d.min > 0 ? d.min * Math.pow(d.max / d.min, x) : d.min + x * (d.max - d.min)
  return snap(d, v)
}

/** One drag retains fractional steps, but never accumulates travel outside the range. */
export function knobDrag(d: ParamDef, start: number, pixels: number) {
  const stepped = isStepped(d)
  const perStep = 30
  const span = stepped ? (d.max - d.min) * perStep : pixels
  let position = stepped ? (start - d.min) * perStep : toT(d, start) * span
  return (delta: number, fine: boolean) => {
    if (!(span > 0)) return start
    if (Number.isFinite(delta)) position = clamp(position + delta * (fine ? 0.1 : 1), 0, span)
    return stepped ? snap(d, d.min + position / perStep) : fromT(d, position / span)
  }
}

export function snap(d: ParamDef, v: number) {
  const c = clamp(Number.isFinite(v) ? v : d.default, d.min, d.max)
  if (c === d.min || c === d.max) return c
  const s = isStepped(d) || d.unit === 'Hz' ? 1 : d.step ?? (d.max - d.min) / 1000
  return s > 0 ? clamp(Math.round(c / s) * s, d.min, d.max) : c
}

const trim = (n: number, digits = 1) => {
  const s = n.toFixed(digits)
  return s === '-0.0' ? '0.0' : s
}

export function fmt(d: ParamDef, v: number): string {
  if (d.show) return d.show(v)
  if (d.options?.length) return d.options[Math.round(v - d.min)] || String(Math.round(v - d.min) + 1)
  if (d.kind === 'switch' || d.kind === 'button') return d.max - d.min === 1 ? (v >= 0.5 ? '켜짐' : '꺼짐') : String(Math.round(v - d.min) + 1)
  switch (d.unit) {
    case 'dB':
      return `${v > 0.04 ? '+' : ''}${trim(v)} dB`
    case 'Hz':
      return v >= 1000 ? `${trim(v / 1000)} k` : `${Math.round(v)} Hz`
    case 'ms':
      return `${Math.round(v)} ms`
    case '%':
      return `${Math.round(v)}%`
  }
  if (isStepped(d)) return String(Math.round(v - d.min) + 1)
  return trim(v)
}

export function parseValue(d: ParamDef, text: string, tempo = 120): number | null {
  const s = text.trim().toLowerCase().replace(/,/g, '.').replace(/\s+/g, '')
  if (!s) return null
  if (d.options?.length) {
    const i = d.options.findIndex((o) => o && o.toLowerCase() === s)
    if (i >= 0) return d.min + i
  }
  const beat = s.match(/^(\d+)\/(\d+)(\.|t)?$/)
  if (beat) {
    if (!Number(beat[2])) return null
    const whole = (60000 / tempo) * 4
    let ms = (whole * Number(beat[1])) / Number(beat[2])
    if (beat[3] === '.') ms *= 1.5
    if (beat[3] === 't') ms *= 2 / 3
    return d.unit === 'ms' ? snap(d, ms) : null
  }
  const m = s.match(/^([+-]?\d*\.?\d+)(k|khz|hz|ms|s|db|%)?$/)
  if (!m) return null
  let n = Number(m[1])
  const u = m[2] ?? ''
  if (u === '%') return snap(d, d.min + (n / 100) * (d.max - d.min))
  if (u === 'k' || u === 'khz') n *= 1000
  if (u === 's') n *= 1000
  if (d.unit === undefined && isStepped(d) && !u) return snap(d, d.min + n - 1)
  return snap(d, n)
}
