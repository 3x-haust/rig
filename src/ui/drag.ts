import { useSyncExternalStore } from 'react'
import { kindOf } from '../gear/catalog'
import { currentPreset, getState } from '../app/store'
import { slotOf, type Zone } from '../model/types'
import { zoneMax } from '../model/ops'

export type Payload = { kind: 'block'; id: string; label: string; gear: string } | { kind: 'gear'; gear: string; label: string } | { kind: 'preset'; key: string; label: string }
export type Target = { kind: 'gap'; zone: Zone; at: number } | { kind: 'block'; id: string; slot: string } | { kind: 'remove' } | { kind: 'preset'; key: string } | null

export interface DragState {
  payload: Payload
  x: number
  y: number
  copy: boolean
  target: Target
}

let state: DragState | null = null
let cancel: (() => void) | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => { subs.delete(f) }
}

export function useDrag() {
  return useSyncExternalStore(subscribe, () => state)
}

export function usePresetDrop() {
  return useSyncExternalStore(subscribe, () => state?.target?.kind === 'preset' ? state.target.key : null)
}

export const dragging = () => state

function nearestGap(list: HTMLElement, x: number): Target {
  const gaps = Array.from(list.querySelectorAll<HTMLElement>('[data-gap]'))
  const distance = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return Math.abs(r.left + r.width / 2 - x)
  }
  const gap = gaps.reduce((best, item) => distance(item) < distance(best) ? item : best)
  const [zone, at] = gap.dataset.gap!.split(':')
  return { kind: 'gap', zone: zone as Zone, at: Number(at) }
}

export function boardGap(room: HTMLElement, x: number, y: number): Extract<Target, { kind: 'gap' }> {
  const pedals = Array.from(room.querySelectorAll<HTMLElement>('.stomp')).map(el => ({ el, rect: el.getBoundingClientRect() }))
  if (!pedals.length) return { kind: 'gap', zone: 'pre', at: 0 }
  const distance = ({ rect: r }: typeof pedals[number]) =>
    Math.max(r.left - x, 0, x - r.right) + 2 * Math.abs(y - r.top - r.height / 2)
  const { el, rect } = pedals.reduce((a, b) => distance(a) <= distance(b) ? a : b)
  const after = x < rect.left + rect.width / 2
  return { kind: 'gap', zone: el.dataset.slot as Zone, at: Number(el.dataset.index) + Number(after) }
}

function findTarget(p: Payload, x: number, y: number, copy: boolean): Target {
  const el = document.elementFromPoint(x, y)
  if (!el) return null
  if (p.kind === 'preset') {
    const row = el.closest<HTMLElement>('[data-preset]')
    return row ? { kind: 'preset', key: row.dataset.preset! } : null
  }
  if (p.kind === 'block' && el.closest('[data-remove]')) return { kind: 'remove' }
  const stage = el.closest<HTMLElement>('#stage-list')
  const room = el.closest<HTMLElement>('.board-room')
  const blk = el.closest<HTMLElement>('[data-block]')
  if (p.kind === 'gear') {
    const kind = kindOf(p.gear)
    if (blk) {
      const slot = blk.dataset.slot!
      if ((slot === 'pre' || slot === 'post' ? 'pedal' : slot) === kind)
        return { kind: 'block', id: blk.dataset.block!, slot }
    }
    if (kind !== 'pedal') {
      if (!room && !stage && !blk) return null
      return { kind: 'block', id: currentPreset(getState())[kind].id, slot: kind }
    }
  }
  const preset = currentPreset(getState())
  let gap = stage ? nearestGap(stage, x) : room ? boardGap(room, x, y) : null
  // Dropping on the middle of another pedal means "move to this position".
  // On the edges the insertion marker still follows the pointer.
  if (p.kind === 'block' && blk && (room || stage) && blk.dataset.block !== p.id) {
    const zone = blk.dataset.slot
    const r = blk.getBoundingClientRect()
    if ((zone === 'pre' || zone === 'post') && Math.abs(x - r.left - r.width / 2) < r.width / 4) {
      const from = preset[zone].findIndex(b => b.id === p.id)
      const index = preset[zone].findIndex(b => b.id === blk.dataset.block)
      gap = { kind: 'gap', zone, at: index + Number(!copy && from >= 0 && from < index) }
    }
  }
  if (!gap || gap.kind !== 'gap') return null
  const list = preset[gap.zone]
  if (p.kind === 'block' && !copy && slotOf(preset, p.id) === gap.zone) {
    const i = list.findIndex(b => b.id === p.id)
    if (gap.at === i || gap.at === i + 1) return null
  } else if (list.length >= zoneMax(gap.zone)) return null
  return gap
}

export function beginDrag(e: React.PointerEvent, payload: Payload, onDrop: (t: Target, copy: boolean) => void, onClick?: () => void) {
  if (e.button !== 0 || !e.isPrimary || cancel) return
  const { clientX: x0, clientY: y0, pointerId } = e
  const handle = e.currentTarget
  const key = getState().cur
  let started = false
  let frame = 0
  let last = 0

  const update = (x: number, y: number, copy: boolean) => {
    state = { payload, x, y, copy, target: findTarget(payload, x, y, copy) }
    emit()
  }
  const scroll = (now: number) => {
    if (!state) return
    const { x, y, copy } = state
    const area = document.elementFromPoint(x, y)?.closest<HTMLElement>(payload.kind === 'preset' ? '.preset-list' : '#stage-list, .board-room')
    const dt = Math.min(32, now - last)
    last = now
    if (area) {
      const r = area.getBoundingClientRect()
      const speed = (pos: number, start: number, end: number) =>
        Math.max(0, pos - end + 38) - Math.max(0, start + 38 - pos)
      const left = area.scrollLeft, top = area.scrollTop
      area.scrollBy(speed(x, r.left, r.right) * dt / 50, speed(y, r.top, r.bottom) * dt / 50)
      if (area.scrollLeft !== left || area.scrollTop !== top) update(x, y, copy)
    }
    frame = requestAnimationFrame(scroll)
  }
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    if (!handle.isConnected || getState().cur !== key) return cleanup()
    if (!started) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return
      started = true
      document.body.classList.add('dragging')
      handle.setPointerCapture(pointerId)
      frame = requestAnimationFrame(scroll)
    }
    update(ev.clientX, ev.clientY, ev.altKey)
  }
  const escape = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return
    ev.preventDefault()
    ev.stopPropagation()
    cleanup()
  }
  const stop = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) cleanup()
  }
  const cleanup = () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', stop)
    window.removeEventListener('lostpointercapture', stop)
    window.removeEventListener('blur', cleanup)
    window.removeEventListener('keydown', escape, true)
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
    document.body.classList.remove('dragging')
    cancel = null
    state = null
    emit()
  }
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    const target = started && findTarget(payload, ev.clientX, ev.clientY, ev.altKey)
    cleanup()
    if (!handle.isConnected || getState().cur !== key) return
    if (!started) return onClick?.()
    if (target) onDrop(target, ev.altKey)
  }
  cancel = cleanup
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', stop)
  window.addEventListener('lostpointercapture', stop)
  window.addEventListener('blur', cleanup)
  window.addEventListener('keydown', escape, true)
}
