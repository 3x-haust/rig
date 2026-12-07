import { useRef, useState } from 'react'
import type { KnobStyle, ParamDef } from '../audio/types'

const SWEEP = 300

export function fmt(p: ParamDef, v: number) {
  if (p.show) return p.show(v)
  if (p.unit === 'dB') return `${v > 0 ? '+' : ''}${v.toFixed(1)}dB`
  return v.toFixed(1)
}

export function useDrag(p: ParamDef, value: number, onChange: (v: number) => void, axis: 'y' | 'x' = 'y') {
  const start = useRef<{ y: number; v: number } | null>(null)
  const [active, setActive] = useState(false)
  const range = p.max - p.min
  const snap = (v: number) => {
    const s = p.step ?? range / 100
    return Math.min(p.max, Math.max(p.min, Math.round(v / s) * s))
  }
  return {
    active,
    handlers: {
      onPointerDown(e: React.PointerEvent) {
        e.preventDefault()
        e.stopPropagation()
        ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
        start.current = { y: axis === 'y' ? e.clientY : -e.clientX, v: value }
        setActive(true)
      },
      onPointerMove(e: React.PointerEvent) {
        if (!start.current) return
        const pos = axis === 'y' ? e.clientY : -e.clientX
        const dy = start.current.y - pos
        const scale = e.shiftKey ? 900 : 180
        onChange(snap(start.current.v + (dy / scale) * range))
      },
      onPointerUp() {
        start.current = null
        setActive(false)
      },
      onPointerCancel() {
        start.current = null
        setActive(false)
      },
      onDoubleClick(e: React.MouseEvent) {
        e.stopPropagation()
        onChange(p.default)
      },
      onWheel(e: React.WheelEvent) {
        const d = -Math.sign(e.deltaY) * (p.step ?? range / 100) * (e.shiftKey ? 1 : 3)
        onChange(snap(value + d))
      },
    },
  }
}

export function Knob({
  p,
  value,
  onChange,
  look,
  size = 44,
  ink,
}: {
  p: ParamDef
  value: number
  onChange: (v: number) => void
  look: KnobStyle
  size?: number
  ink?: string
}) {
  const { active, handlers } = useDrag(p, value, onChange)
  const t = (value - p.min) / (p.max - p.min)
  const angle = -SWEEP / 2 + t * SWEEP
  return (
    <div className={`knob-wrap${active ? ' active' : ''}`} style={{ color: ink }}>
      <div
        className={`knob knob-${look}`}
        style={{ width: size, height: size }}
        role="slider"
        aria-label={p.label}
        aria-valuemin={p.min}
        aria-valuemax={p.max}
        aria-valuenow={value}
        tabIndex={0}
        onKeyDown={(e) => {
          const s = p.step ?? (p.max - p.min) / 100
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(p.max, value + s * 5))
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(p.min, value - s * 5))
        }}
        {...handlers}
      >
        <div className="knob-skirt" />
        <div className="knob-cap" style={{ transform: `rotate(${angle}deg)` }}>
          <div className="knob-pointer" />
        </div>
      </div>
      <div className="knob-label">{p.label}</div>
      <div className="knob-value">{fmt(p, value)}</div>
    </div>
  )
}

export function MiniSlider({ p, value, onChange, ink }: { p: ParamDef; value: number; onChange: (v: number) => void; ink?: string }) {
  const { handlers } = useDrag(p, value, onChange)
  const t = (value - p.min) / (p.max - p.min)
  return (
    <div className="mini" style={{ color: ink }} title={`${p.label} ${fmt(p, value)}`}>
      <div className="mini-track" {...handlers}>
        <div className="mini-cap" style={{ bottom: `calc(${t * 100}% - 6px)` }} />
      </div>
      <div className="mini-label">{p.label}</div>
    </div>
  )
}

export function Toggle({ p, value, onChange, ink }: { p: ParamDef; value: number; onChange: (v: number) => void; ink?: string }) {
  return (
    <button
      className={`toggle${value ? ' on' : ''}`}
      style={{ color: ink }}
      onClick={(e) => {
        e.stopPropagation()
        onChange(value ? 0 : 1)
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span className="toggle-bat" />
      <span className="toggle-label">{p.label}</span>
    </button>
  )
}
