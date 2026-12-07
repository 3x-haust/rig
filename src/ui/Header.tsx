import { useEffect, useRef, useState } from 'react'
import type { Rig } from '../audio/rig'
import { Knob } from './Knob'

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

function noteOf(hz: number, a4 = 440) {
  const n = 12 * Math.log2(hz / a4) + 69
  const r = Math.round(n)
  return { name: NOTES[((r % 12) + 12) % 12], octave: Math.floor(r / 12) - 1, cents: (n - r) * 100 }
}

export function useRaf(fn: () => void, on: boolean, fps = 30) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (!on) return
    let id = 0
    let last = 0
    const loop = (t: number) => {
      if (t - last > 1000 / fps) {
        last = t
        ref.current()
      }
      id = requestAnimationFrame(loop)
    }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [on, fps])
}

export function Meter({ rig, label, which }: { rig: Rig | null; label: string; which: 'input' | 'output' }) {
  const [v, setV] = useState(0)
  const [clip, setClip] = useState(0)
  const hold = useRef(0)
  useRaf(
    () => {
      if (!rig) return
      const peak = rig.levels()[which]
      hold.current = Math.max(peak, hold.current * 0.86)
      setV(hold.current)
      if (peak >= 0.98) setClip(Date.now())
    },
    Boolean(rig),
    30,
  )
  const db = 20 * Math.log10(Math.max(v, 1e-5))
  const segs = 12
  const lit = Math.round(((db + 48) / 48) * segs)
  const clipping = Date.now() - clip < 900
  return (
    <div className="meter" title={`${label} ${db > -90 ? db.toFixed(1) : '-∞'} dB`}>
      <div className="meter-bar">
        {Array.from({ length: segs }, (_, i) => (
          <span key={i} className={`seg${i < lit ? ' lit' : ''}${i >= segs - 2 ? ' hot' : i >= segs - 4 ? ' warm' : ''}${clipping && i === segs - 1 ? ' clip' : ''}`} />
        ))}
      </div>
      <div className="meter-label">{label}</div>
    </div>
  )
}

export interface PitchRead {
  name: string
  octave: number
  cents: number
  hz: number
}

export function usePitch(rig: Rig | null, on: boolean) {
  const [read, setRead] = useState<PitchRead | null>(null)
  const smooth = useRef<number | null>(null)
  const miss = useRef(0)
  useRaf(
    () => {
      if (!rig) return
      const p = rig.pitch()
      if (!p || p.clarity < 0.8) {
        miss.current++
        if (miss.current > 12) {
          setRead(null)
          smooth.current = null
        }
        return
      }
      miss.current = 0
      const prev = smooth.current
      const hz = prev && Math.abs(1200 * Math.log2(p.hz / prev)) < 60 ? prev * 0.7 + p.hz * 0.3 : p.hz
      smooth.current = hz
      setRead({ ...noteOf(hz), hz })
    },
    Boolean(rig) && on,
    20,
  )
  return read
}

export function MasterKnob({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <Knob
      p={{ id: 'master', label: 'MASTER', min: 0, max: 10, default: 6, step: 0.1 }}
      value={value}
      onChange={onChange}
      look="chrome"
      size={40}
      ink="#d8d8d8"
    />
  )
}
