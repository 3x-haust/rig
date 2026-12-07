import { useRef, useState } from 'react'
import type { ParamDef } from '../audio/types'
import { useDrag } from '../ui/Knob'

const SWEEP = 300

export function Encoder({ p, value, onChange, onTouch }: { p?: ParamDef; value: number; onChange: (v: number) => void; onTouch?: (on: boolean) => void }) {
  const dummy: ParamDef = { id: 'none', label: '', min: 0, max: 1, default: 0 }
  const { active, handlers } = useDrag(p ?? dummy, value, p ? onChange : () => undefined)
  const t = p ? (value - p.min) / (p.max - p.min || 1) : 0
  return (
    <div
      className={`enc${active ? ' active' : ''}${p ? '' : ' idle'}`}
      role={p ? 'slider' : undefined}
      aria-label={p?.label}
      aria-valuemin={p?.min}
      aria-valuemax={p?.max}
      aria-valuenow={p ? value : undefined}
      tabIndex={p ? 0 : -1}
      onKeyDown={(e) => {
        if (!p) return
        const s = p.step ?? (p.max - p.min) / 100
        const d = p.step === 1 ? 1 : s * 5
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(p.max, value + d))
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(p.min, value - d))
      }}
      onPointerEnter={() => onTouch?.(true)}
      onPointerLeave={() => onTouch?.(false)}
      {...handlers}
    >
      <span className="enc-nut" />
      <span className="enc-cap" style={{ transform: `rotate(${-SWEEP / 2 + t * SWEEP}deg)` }}>
        <span className="enc-knurl" />
        <span className="enc-top" />
        <span className="enc-mark" />
      </span>
    </div>
  )
}

export interface Strip {
  text: string
  sub?: string
  color?: string
  dim?: boolean
}

export function Footswitch({
  label,
  strip,
  led,
  ledColor,
  onPress,
  onHold,
  hint,
  blink,
}: {
  blink?: number
  label: string
  strip?: Strip
  led?: boolean
  ledColor?: string
  onPress: () => void
  onHold?: () => void
  hint?: string
}) {
  const timer = useRef<number | null>(null)
  const held = useRef(false)
  const [down, setDown] = useState(false)
  const release = (fire: boolean) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setDown(false)
    if (fire && !held.current) onPress()
    held.current = false
  }
  return (
    <div className="fs">
      <div className={`scribble${strip?.dim ? ' dim' : ''}`} style={{ '--ink': strip?.color ?? '#e9ecdf' } as React.CSSProperties}>
        <b>{strip?.text ?? ''}</b>
        <span>{strip?.sub ?? ''}</span>
      </div>
      <span
        className={`fs-led${led ? ' on' : ''}${blink ? ' blink' : ''}`}
        style={{ '--led': ledColor ?? '#ff3b2f', animationDuration: blink ? `${blink}ms` : undefined } as React.CSSProperties}
      />
      <button
        className={`fs-cap${down ? ' down' : ''}`}
        title={hint}
        aria-label={hint ?? label}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
          setDown(true)
          held.current = false
          if (onHold)
            timer.current = window.setTimeout(() => {
              held.current = true
              onHold()
            }, 650)
        }}
        onPointerUp={() => release(true)}
        onPointerCancel={() => release(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onPress()
          }
        }}
      >
        <span className="fs-ring" />
        <span className="fs-dome" />
      </button>
      <span className="silk">{label}</span>
    </div>
  )
}

export function SideKey({ label, on, onClick, title }: { label: string; on?: boolean; onClick: () => void; title?: string }) {
  return (
    <button className={`skey${on ? ' on' : ''}`} onClick={onClick} title={title}>
      <span className="skey-led" />
      <span className="skey-cap" />
      <span className="silk">{label}</span>
    </button>
  )
}

export function Slide({ options, value, onChange, label }: { options: [string, string][]; value: string; onChange: (v: string) => void; label: string }) {
  const i = Math.max(0, options.findIndex(([id]) => id === value))
  return (
    <div className="slide" role="radiogroup" aria-label={label}>
      <span className="silk top">{label}</span>
      <div className="slide-body">
        <div className="slide-slot" onClick={() => onChange(options[(i + 1) % options.length][0])}>
          <span className="slide-bat" style={{ left: `${(i / Math.max(1, options.length - 1)) * 100}%` }} />
        </div>
        <div className="slide-legend">
          {options.map(([id, text]) => (
            <button key={id} role="radio" aria-checked={id === value} className={id === value ? 'on' : ''} onClick={() => onChange(id)}>
              {text}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Rocker({ on, onClick, disabled }: { on: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <div className="rocker-wrap">
      <button className={`power-rocker${on ? ' on' : ''}`} onClick={onClick} disabled={disabled} aria-label="전원" aria-pressed={on}>
        <span className="pr-face" />
      </button>
      <span className="silk">POWER</span>
    </div>
  )
}

export function Screw() {
  return <span className="screw" aria-hidden />
}
