import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ParamDef } from '../gear/types'
import { fromT, isStepped, knobDrag, snap, toT } from '../gear/format'
import { getState } from '../app/store'
import { newGesture } from '../app/actions'

export interface KnobInput {
  def: ParamDef
  value: number
  onChange: (v: number, group: string) => void
  axis?: 'knob' | 'vertical' | 'horizontal'
  disabled?: boolean
}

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
  const clicks = useRef(0)
  const cancelDrag = useRef<(() => void) | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || disabled) return
    const onEnter = () => (hoverAt.current = performance.now())
    const onWheel = (e: WheelEvent) => {
      const s = getState().settings
      if (!s.wheelKnobs || e.ctrlKey || cancelDrag.current) return
      if (document.activeElement !== el) return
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
      clicks.current = 0
      e.preventDefault()
      reset()
      return
    }
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    el.focus({ preventScroll: true })
    const s = getState().settings
    const { def: d, value: start } = live.current
    const key = getState().cur
    const group = newGesture()
    const pointer = e.pointerId
    const stepped = isStepped(d)
    const advance = knobDrag(d, start, s.knobPixels)
    let lastX = e.clientX
    let lastY = e.clientY
    let direction: 'horizontal' | 'vertical' | null = null
    el.setPointerCapture(pointer)

    // One coordinate space throughout. Switching to relative movement while the
    // webview recentres the pointer can turn an upward drag into a jump to zero.
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return
      if (!el.isConnected || live.current.def.id !== d.id || getState().cur !== key) return cancel()
      const dx = ev.clientX - lastX
      const dy = ev.clientY - lastY
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
      if (!direction) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 3) return
        direction = axis === 'knob' ? (Math.abs(dy) >= Math.abs(dx) ? 'vertical' : 'horizontal') : axis
        clicks.current = 0
        if (s.pointerLock && e.pointerType === 'mouse') document.body.classList.add('turning-knob')
        setDragging(true)
      }
      lastX = ev.clientX
      lastY = ev.clientY
      const delta = direction === 'horizontal' ? dx : -dy
      if (!delta) return
      const next = advance(delta, ev.shiftKey)
      if (next !== live.current.value) live.current.onChange(next, group)
    }
    const cancel = () => {
      cancelDrag.current = null
      window.removeEventListener('blur', cancel)
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', lost)
      document.removeEventListener('lostpointercapture', lost)
      if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer)
      document.body.classList.remove('turning-knob')
      setDragging(false)
    }
    const lost = (ev: PointerEvent) => {
      if (ev.pointerId === pointer) cancel()
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return
      cancel()
      if (direction) return flash()
      if (getState().cur !== key || live.current.def.id !== d.id) return
      clicks.current++
      if (stepped && axis === 'knob' && d.kind === 'switch') {
        const { value: v, onChange: f } = live.current
        f(v >= d.max ? d.min : v + 1, group)
      }
    }
    cancelDrag.current = cancel
    window.addEventListener('blur', cancel)
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', lost)
    document.addEventListener('lostpointercapture', lost)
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
        if (clicks.current >= 2) reset()
        clicks.current = 0
      },
    },
  }
}
