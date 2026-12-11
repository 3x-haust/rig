import { useMemo, useRef, useState } from 'react'
import { newGesture, setCabMic } from '../app/actions'
import { gearInfo } from '../gear/model'
import { cabSpeakers, micSpot, micState, type Speaker } from '../gear/cabSpeakers'
import { usePhoto } from '../gear/photo'
import type { Block } from '../model/types'
import { menuFromEvent } from './ContextMenu'
import type { Layout } from './App'

const HOME = { micX: 0, micDir: 0, micCm: 2, micAngle: 0 }
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

export function CabStage({ block, layout }: { block: Block; layout: Layout }) {
  const g = gearInfo(block.gear)
  const photo = usePhoto(block.gear)
  const spk = useMemo(() => (g?.pedal ? cabSpeakers(g.pedal) : []), [g])
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; group: string; dx: number; dy: number; spk: number } | null>(null)
  const wheel = useRef<{ group: string; t: number } | null>(null)
  const [live, setLive] = useState(false)
  const cellW = layout.wide ? 760 : Math.min(Math.round(layout.mainW * 0.4), 460)
  const cellH = layout.editH - 44 - 32 - 22
  if (!g || !spk.length) return <div className="big-photo" style={{ width: cellW }} />

  const ppi = Math.min((cellW - 32) / g.widthIn, cellH / g.heightIn, 180)
  const W = g.widthIn * ppi
  const H = g.heightIn * ppi
  const m = micState(block, spk.length)
  const s = spk[m.spk]
  const rad = (d: number) => (d * Math.PI) / 180
  const cx = s.x * W + Math.cos(rad(m.dir)) * (m.pct / 100) * s.r * W
  const cy = s.y * H + Math.sin(rad(m.dir)) * (m.pct / 100) * s.r * W
  const head = Math.max(9, 0.63 * ppi) * (1 + ((m.cm - 2) / 28) * 0.4)
  const lift = 1.5 + (m.cm - 2) * 0.55

  const place = (px: number, py: number, keep?: number) => {
    const inside = spk.findIndex((q) => Math.hypot(px - q.x * W, py - q.y * H) <= q.r * W)
    const i = inside >= 0 ? inside : (keep ?? nearest(spk, px / W, py / H, W, H))
    const q = spk[i]
    const dx = px - q.x * W
    const dy = py - q.y * H
    const pct = Math.round(clamp((Math.hypot(dx, dy) / (q.r * W)) * 100, 0, 100))
    const dir = pct ? Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) : m.dir
    return { micSpk: i, micX: pct, micDir: dir }
  }

  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  const nudge = (ax: number, ay: number) => {
    const step = s.r * W * 0.05
    const next = place(cx + ax * step, cy + ay * step, m.spk)
    setCabMic(next.micSpk === m.spk ? next : { ...next, micSpk: m.spk }, `mic-key:${block.id}`)
  }

  const distance = (d: number, group: string) => setCabMic({ micCm: clamp(Math.round((m.cm + d) * 2) / 2, 2, 30) }, group)
  const reset = () => setCabMic(HOME)
  const where = `${spk.length > 1 ? `스피커 ${m.spk + 1} · ` : ''}${micSpot(m.pct)}`

  return (
    <div className="big-photo cab-stage" style={{ width: cellW }}>
      <div
        ref={box}
        className={`mic-photo${live ? ' live' : ''}${block.on ? '' : ' off'}`}
        style={{ width: W, height: H }}
        role="slider"
        tabIndex={0}
        aria-label="마이크 위치"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={m.pct}
        aria-valuetext={`${where}, 그릴에서 ${m.cm} cm, 축 ${m.angle}도`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const [px, py] = local(e)
          const onHead = Math.hypot(px - cx, py - cy) <= head * 1.3
          drag.current = { id: e.pointerId, group: newGesture(), dx: onHead ? px - cx : 0, dy: onHead ? py - cy : 0, spk: m.spk }
          e.currentTarget.setPointerCapture(e.pointerId)
          setLive(true)
          if (!onHead) {
            const next = place(px, py)
            drag.current.spk = next.micSpk
            setCabMic(next, drag.current.group)
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || d.id !== e.pointerId) return
          const [px, py] = local(e)
          const next = place(px - d.dx, py - d.dy, d.spk)
          d.spk = next.micSpk
          setCabMic(next, d.group)
        }}
        onPointerUp={() => {
          drag.current = null
          setLive(false)
        }}
        onLostPointerCapture={() => {
          drag.current = null
          setLive(false)
        }}
        onDoubleClick={reset}
        onWheel={(e) => {
          if (!e.deltaY) return
          const now = performance.now()
          if (!wheel.current || now - wheel.current.t > 600) wheel.current = { group: newGesture(), t: now }
          wheel.current.t = now
          distance(e.deltaY > 0 ? 0.5 : -0.5, wheel.current.group)
        }}
        onKeyDown={(e) => {
          const k = e.key
          if (k === 'ArrowLeft') nudge(-1, 0)
          else if (k === 'ArrowRight') nudge(1, 0)
          else if (k === 'ArrowUp') nudge(0, -1)
          else if (k === 'ArrowDown') nudge(0, 1)
          else if (k === 'PageUp' || k === '-') distance(-1, `mic-cm:${block.id}`)
          else if (k === 'PageDown' || k === '=' || k === '+') distance(1, `mic-cm:${block.id}`)
          else if (k === 'Tab' || k === 'Escape') return
          else if (/^[1-9]$/.test(k) && Number(k) <= spk.length) setCabMic({ micSpk: Number(k) - 1 })
          else if (k === 'Home' || k === '0') reset()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
        onContextMenu={(e) =>
          menuFromEvent(e, [
            { label: 'IR 녹음 위치로', hint: '더블클릭', run: reset },
            '-',
            ...spk.map((_, i) => ({ label: `스피커 ${i + 1}`, checked: i === m.spk, run: () => setCabMic({ micSpk: i }) })),
          ])
        }
      >
        {!photo.dead && <img src={photo.src} onError={photo.onError} alt="" draggable={false} />}
        <svg width={W} height={H} aria-hidden="true">
          <defs>
            <radialGradient id="mic-mesh" cx="40%" cy="35%" r="75%">
              <stop offset="0" stopColor="#e9e8e3" />
              <stop offset="0.55" stopColor="#a8aaac" />
              <stop offset="1" stopColor="#5d6063" />
            </radialGradient>
            <linearGradient id="mic-body" x1="0" x2="1">
              <stop offset="0" stopColor="#141516" />
              <stop offset="0.35" stopColor="#4a4d51" />
              <stop offset="0.6" stopColor="#2a2c2f" />
              <stop offset="1" stopColor="#101112" />
            </linearGradient>
            <pattern id="mic-holes" width="2.4" height="2.4" patternUnits="userSpaceOnUse">
              <circle cx="1.2" cy="1.2" r="0.55" fill="rgba(20,20,22,0.55)" />
            </pattern>
            <filter id="mic-soft" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={1 + lift * 0.35} />
            </filter>
          </defs>
          <g className="xray">
            {spk.map((q, i) => (
              <g key={i} className={i === m.spk ? 'cur' : undefined}>
                <circle cx={q.x * W} cy={q.y * H} r={q.r * W} />
                <circle cx={q.x * W} cy={q.y * H} r={q.r * W * 0.72} className="fold" />
                <circle cx={q.x * W} cy={q.y * H} r={q.r * W * 0.24} />
              </g>
            ))}
          </g>
          <g className="mic-shadow" filter="url(#mic-soft)" opacity={Math.max(0.22, 0.6 - m.cm * 0.012)}>
            <g transform={`translate(${cx + lift} ${cy + lift * 0.8}) rotate(${-m.angle})`}>
              <circle r={head} fill="#000" />
              <rect x={-head * 0.62} y={0} width={head * 1.24} height={head * 3.4} rx={head * 0.5} fill="#000" />
            </g>
          </g>
          <g className="mic" transform={`translate(${cx} ${cy}) rotate(${-m.angle})`}>
            <rect x={-head * 0.16} y={head * 3.2} width={head * 0.32} height={H} fill="url(#mic-body)" opacity="0.9" />
            <rect x={-head * 0.62} y={0} width={head * 1.24} height={head * 3.5} rx={head * 0.55} fill="url(#mic-body)" />
            <rect x={-head * 0.62} y={head * 0.95} width={head * 1.24} height={head * 0.22} fill="#5b5e62" opacity="0.6" />
            <ellipse cx={0} cy={0} rx={head * Math.cos(rad(m.angle) * 0.6)} ry={head} fill="url(#mic-mesh)" />
            <ellipse cx={0} cy={0} rx={head * Math.cos(rad(m.angle) * 0.6)} ry={head} fill="url(#mic-holes)" />
            <ellipse cx={0} cy={0} rx={head * Math.cos(rad(m.angle) * 0.6) - 0.6} ry={head - 0.6} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
          </g>
        </svg>
      </div>
      <div className="mic-read" aria-hidden="true">
        <span>{where}</span>
        <span>{m.cm} cm</span>
        <span>{m.angle}°</span>
      </div>
    </div>
  )
}

function nearest(spk: Speaker[], x: number, y: number, W: number, H: number) {
  let best = 0
  let d = Infinity
  spk.forEach((q, i) => {
    const e = Math.hypot((x - q.x) * W, (y - q.y) * H) / (q.r * W)
    if (e < d) {
      d = e
      best = i
    }
  })
  return best
}
