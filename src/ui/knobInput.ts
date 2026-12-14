import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ParamDef } from '../gear/types'
import { fromT, isStepped, snap, toT } from '../gear/format'
import { getState } from '../app/store'
import { newGesture } from '../app/actions'

export interface KnobInput {
  def: ParamDef
  value: number
  onChange: (v: number, group: string) => void
  axis?: 'knob' | 'vertical' | 'horizontal'
  disabled?: boolean
}

const STEP_PX = 30

export function useKnobInput({ def, value, onChange, axis = 'knob', disabled }: KnobInput) {
  const ref = useRef<HTMLElement | null>(null)
  const [dragging, setDragging] = useState(false)
  const [bubble, setBubble] = useState(false)
  const live = useRef({ def, value, onChange })
  useLayoutEffect(() => {
    live.current = { def, value, onChange }
  }, [def, value, onChange])
  const hoverAt = useRef(0)
  const wheelGroup = useRef('')
  const bubbleTimer = useRef(0)
  const cancelDrag = useRef<(() => void) | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || disabled) return
    const onEnter = () => (hoverAt.current = performance.now())
    const onWheel = (e: WheelEvent) => {
      const s = getState().settings
      if (!s.wheelKnobs || e.ctrlKey || cancelDrag.current) return
      if (el.closest('.play, .topbar.playing') && document.activeElement !== el) return
      if (performance.now() - hoverAt.current < 200) return
      e.preventDefault()
      e.stopPropagation()
      const { def: d, value: v, onChange: f } = live.current
      const raw = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0
      const notch = e.deltaMode === 1 || (raw !== 0 && raw % 120 === 0)
      const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? -e.deltaY : e.deltaX
      if (!dy) return
      let next: number
      if (isStepped(d)) next = snap(d, v + Math.sign(dy))
      else if (notch) next = fromT(d, toT(d, v) + Math.sign(dy) * (e.shiftKey ? 0.001 : 0.01))
      else next = fromT(d, toT(d, v) + (dy / s.knobPixels) * (e.shiftKey ? 0.1 : 1))
      if (!wheelGroup.current) wheelGroup.current = `wheel:${newGesture()}`
      f(next, wheelGroup.current)
      flash()
    }
    el.addEventListener('pointerenter', onEnter)
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      cancelDrag.current?.()
      clearTimeout(bubbleTimer.current)
      el.removeEventListener('pointerenter', onEnter)
      el.removeEventListener('wheel', onWheel)
    }
  }, [disabled])

  function flash() {
    setBubble(true)
    clearTimeout(bubbleTimer.current)
    bubbleTimer.current = window.setTimeout(() => {
      setBubble(false)
      wheelGroup.current = ''
    }, 600)
  }

  const reset = () => {
    const { def: d, onChange: f } = live.current
    f(d.default, newGesture())
    flash()
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0 || !e.isPrimary || cancelDrag.current) return
    e.stopPropagation()
    if (e.altKey) {
      e.preventDefault()
      reset()
      return
    }
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    el.focus({ preventScroll: true })
    const s = getState().settings
    const start = live.current.value
    const d0 = live.current.def
    const group = newGesture()
    let acc = 0
    let lastX = e.clientX
    let lastY = e.clientY
    const pointer = e.pointerId
    const stepped = isStepped(d0)
    let direction: 'horizontal' | 'vertical' | null = null
    let locked = false
    let finished = false
    el.setPointerCapture(pointer)
    const lock = () => {
      if (!s.pointerLock || !el.requestPointerLock || e.pointerType !== 'mouse') return
      try {
        const result = el.requestPointerLock() as Promise<void> | undefined
        result?.then(
          () => {
            if (finished && document.pointerLockElement === el) document.exitPointerLock()
          },
          () => undefined,
        )
      } catch {
        // Pointer capture still works on webviews without pointer lock.
      }
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return
      const dx = locked ? ev.movementX : ev.clientX - lastX
      const dy = locked ? ev.movementY : ev.clientY - lastY
      // Ignore small movements on click. Keep the first deliberate drag axis.
      if (!direction) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 3) return
        direction = axis === 'knob' ? (Math.abs(dy) >= Math.abs(dx) ? 'vertical' : 'horizontal') : axis
        setDragging(true)
        lock()
      }
      lastX = ev.clientX
      lastY = ev.clientY
      const delta = direction === 'horizontal' ? dx : -dy
      if (!delta) return
      acc += delta * (ev.shiftKey ? 0.1 : 1)
      const { def: d, onChange: f } = live.current
      const next = stepped ? snap(d, start + Math.trunc(acc / STEP_PX)) : fromT(d, toT(d, start) + acc / s.knobPixels)
      if (next !== live.current.value) f(next, group)
    }
    const cancel = () => {
      finished = true
      cancelDrag.current = null
      window.removeEventListener('blur', cancel)
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', cancel)
      document.removeEventListener('pointerlockchange', onLock)
      if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer)
      if (document.pointerLockElement === el) document.exitPointerLock()
      setDragging(false)
    }
    const onLock = () => {
      if (document.pointerLockElement === el) locked = true
      else if (locked) cancel()
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return
      cancel()
      if (direction) flash()
      if (!direction && stepped && axis === 'knob' && d0.kind === 'switch') {
        const { def: d, value: v, onChange: f } = live.current
        f(v >= d.max ? d.min : v + 1, newGesture())
      }
    }
    cancelDrag.current = cancel
    window.addEventListener('blur', cancel)
    document.addEventListener('pointerlockchange', onLock)
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', cancel)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return
    const { def: d, value: v, onChange: f } = live.current
    const stepped = isStepped(d)
    const fine = e.shiftKey ? 0.001 : 0.01
    let next: number | null = null
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = stepped ? snap(d, v + 1) : fromT(d, toT(d, v) + fine)
        break
      case 'ArrowDown':
      case 'ArrowLeft':
        next = stepped ? snap(d, v - 1) : fromT(d, toT(d, v) - fine)
        break
      case 'PageUp':
        next = stepped ? snap(d, v + 1) : fromT(d, toT(d, v) + 0.1)
        break
      case 'PageDown':
        next = stepped ? snap(d, v - 1) : fromT(d, toT(d, v) - 0.1)
        break
      case 'Home':
        next = d.min
        break
      case 'End':
        next = d.max
        break
    }
    if (next === null) return
    e.preventDefault()
    e.stopPropagation()
    if (!wheelGroup.current) wheelGroup.current = `key:${newGesture()}`
    f(next, wheelGroup.current)
    flash()
  }

  return {
    ref,
    dragging,
    bubble: dragging || bubble,
    reset,
    handlers: {
      onPointerDown,
      onKeyDown,
      onDoubleClick: (e: React.MouseEvent) => {
        e.stopPropagation()
        reset()
      },
    },
  }
}
