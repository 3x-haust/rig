import { useEffect, useRef, useState } from 'react'
import type { ParamDef } from '../gear/types'
import { fmt, isStepped, parseValue, toT } from '../gear/format'
import { useKnobInput } from './knobInput'
import { menuFromEvent, type MenuItem } from './ContextMenu'
import { learn, midiFor, unlink } from '../app/keyboard'
import { getState, useApp } from '../app/store'
import { isMac } from '../platform'

const SWEEP = 270

const midiMenu = (target: string): MenuItem[] => {
  const link = midiFor(target)
  return [
    '-',
    { label: 'MIDI 연결…', hint: link && `CC ${link.cc}`, run: () => learn(target) },
    { label: 'MIDI 연결 지우기', disabled: !link, run: () => unlink(target) },
  ]
}

export interface KnobProps {
  def: ParamDef
  value: number
  onChange: (v: number, group: string) => void
  name: string
  size?: number
  showLabel?: boolean
  showValue?: boolean
  className?: string
  tip?: string
  /** What a MIDI knob linked to this one turns, as `gear:parameter`. */
  midi?: string
}

export function Knob({ def, value, onChange, name, size = 52, showLabel = true, showValue = true, className = '', tip, midi }: KnobProps) {
  const k = useKnobInput({ def, value, onChange })
  const learning = useApp((s) => midi !== undefined && s.ui.learning === midi)
  const [editing, setEditing] = useState(false)
  const t = toT(def, value)
  const stepped = isStepped(def)
  const n = def.max - def.min + 1
  const angle = stepped && n > 1 ? -SWEEP / 2 + ((value - def.min) / (n - 1)) * SWEEP : -SWEEP / 2 + t * SWEEP
  const text = fmt(def, value)
  const r = size / 2

  return (
    <div className={`knob ${className}`} data-learning={learning || undefined} style={{ '--kd': `${size}px` } as React.CSSProperties}>
      {showLabel && <div className="knob-label">{def.label}</div>}
      <div
        ref={k.ref as React.RefObject<HTMLDivElement>}
        className={`knob-face${k.dragging ? ' dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={`${name} ${def.label}`}
        aria-valuemin={def.min}
        aria-valuemax={def.max}
        aria-valuenow={value}
        aria-valuetext={text}
        data-tip={tip}
        {...k.handlers}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            setEditing(true)
            return
          }
          k.handlers.onKeyDown(e)
        }}
        onContextMenu={(e) =>
          menuFromEvent(e, [
            { label: '처음 값으로', hint: `${isMac ? '⌥' : 'Alt+'}클릭`, run: k.reset },
            { label: '값 입력…', run: () => setEditing(true) },
            ...(midi ? midiMenu(midi) : []),
          ])
        }
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle cx={r} cy={r} r={r - 1} className="knob-ring" />
          {size > 54 && Array.from({ length: 11 }, (_, i) => (
            <line key={i} x1={r} y1={-2} x2={r} y2={i % 5 ? -5 : -8} className="knob-tick" transform={`rotate(${-135 + 27 * i} ${r} ${r})`} />
          ))}
          <circle cx={r} cy={r} r={r - 2} className="knob-level" pathLength="360" strokeDasharray={`${angle + SWEEP / 2} 360`} transform={`rotate(135 ${r} ${r})`} />
          <circle cx={r} cy={r} r={r - 5} className="knob-cap" />
          <line x1={r} y1={r * 0.75} x2={r} y2={6} className="knob-ptr" transform={`rotate(${angle} ${r} ${r})`} />
        </svg>
        {k.bubble && !showValue && <div className="knob-bubble num">{text}</div>}
        {k.bubble && showValue && k.dragging && <div className="knob-bubble num">{text}</div>}
      </div>
      {(showValue || editing) &&
        (editing ? (
          <ValueEntry def={def} value={value} onDone={(v) => {
            setEditing(false)
            if (v !== null) onChange(v, `entry:${Date.now()}`)
          }} />
        ) : (
          <button className="knob-value disp num" tabIndex={-1} onClick={() => setEditing(true)} aria-label={`${def.label} 값 입력`}>
            {text}
          </button>
        ))}
    </div>
  )
}

export function ValueEntry({ def, value, onDone }: { def: ParamDef; value: number; onDone: (v: number | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(fmt(def, value))
  useEffect(() => {
    ref.current?.select()
  }, [])
  const tempo = getState().metronome.bpm
  const finished = useRef(false)
  const finish = (save: boolean) => {
    if (finished.current) return
    finished.current = true
    onDone(save && text !== fmt(def, value) ? parseValue(def, text, tempo) : null)
  }
  return (
    <input
      ref={ref}
      className="knob-value knob-entry disp num"
      value={text}
      onChange={(e) => setText(e.target.value)}
      aria-label={`${def.label} 값`}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') return
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      onBlur={() => finish(true)}
    />
  )
}
