import { useSyncExternalStore } from 'react'

export type Payload = { kind: 'block'; id: string; label: string; gear: string } | { kind: 'gear'; gear: string; label: string } | { kind: 'preset'; key: string; label: string }

export type Target = { kind: 'gap'; zone: 'pre' | 'post'; at: number } | { kind: 'block'; id: string; slot: string } | { kind: 'remove' } | { kind: 'preset'; key: string } | null

export interface DragState {
  payload: Payload
  x: number
  y: number
  copy: boolean
  target: Target
}

let state: DragState | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function useDrag() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )
}

export const dragging = () => state

function gapsNear(x: number, y: number, stage: HTMLElement) {
  let best: { el: HTMLElement; d: number } | null = null
  stage.querySelectorAll<HTMLElement>('[data-gap]').forEach((el) => {
    if (el.dataset.full === 'true') return
    const r = el.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const d = Math.abs(cx - x) + Math.abs(cy - y) * 2
    if (!best || d < best.d) best = { el, d }
  })
  return (best as { el: HTMLElement; d: number } | null)?.el ?? null
}

function gapOf(el: HTMLElement): Target {
  const [zone, at] = (el.dataset.gap ?? '').split(':')
  return { kind: 'gap', zone: zone as 'pre' | 'post', at: Number(at) }
}

function findTarget(p: Payload, x: number, y: number): Target {
  const el = document.elementFromPoint(x, y) as HTMLElement | null
  if (p.kind === 'preset') {
    const row = el?.closest<HTMLElement>('[data-preset]')
    return row ? { kind: 'preset', key: row.dataset.preset! } : null
  }
  const stage = document.getElementById('stage-list')
  if (!stage) return null
  const r = stage.getBoundingClientRect()
  const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  if (!inside) return p.kind === 'block' ? { kind: 'remove' } : null
  const gap = el?.closest<HTMLElement>('[data-gap]')
  if (gap && gap.dataset.full !== 'true') return gapOf(gap)
  const blk = el?.closest<HTMLElement>('[data-block]')
  if (blk && p.kind === 'gear') return { kind: 'block', id: blk.dataset.block!, slot: blk.dataset.slot ?? '' }
  const near = gapsNear(x, y, stage)
  return near ? gapOf(near) : null
}

export function beginDrag(e: React.PointerEvent, payload: Payload, onDrop: (t: Target, copy: boolean) => void, onClick?: () => void) {
  if (e.button !== 0) return
  const x0 = e.clientX
  const y0 = e.clientY
  let started = false
  const move = (ev: PointerEvent) => {
    if (!started) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return
      started = true
      document.body.classList.add('dragging')
    }
    state = { payload, x: ev.clientX, y: ev.clientY, copy: ev.altKey, target: findTarget(payload, ev.clientX, ev.clientY) }
    emit()
  }
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && started) {
      ev.preventDefault()
      ev.stopPropagation()
      cleanup()
    }
  }
  const cleanup = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('keydown', key, true)
    document.body.classList.remove('dragging')
    state = null
    emit()
  }
  const up = (ev: PointerEvent) => {
    const s = state
    cleanup()
    if (!started) return onClick?.()
    if (s?.target) onDrop(s.target, ev.altKey)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('keydown', key, true)
}
