import { useMemo, useRef, useState } from 'react'
import { newGesture, setCabMic } from '../app/actions'
import { gearInfo } from '../gear/model'
import { cabSpeakers, micKey, micSpot, micState, type Speaker } from '../gear/cabSpeakers'
import { micModel, type MicModel } from '../gear/mics'
import { usePhoto } from '../gear/photo'
import type { Block } from '../model/types'
import { menuFromEvent } from './ContextMenu'

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const home = (n: 1 | 2): Record<string, number> => (n === 1 ? { micX: 0, micDir: 0, micCm: 2, micAngle: 0 } : { mic2X: 35, mic2Dir: 180, mic2Cm: 4, mic2Angle: 0 })

export function micWhere(block: Block, n: 1 | 2) {
  const g = gearInfo(block.gear)
  const spk = g?.pedal ? cabSpeakers(g.pedal) : []
  const m = micState(block, spk.length, n)
  return `${spk.length > 1 ? `스피커 ${m.spk + 1} · ` : ''}${micSpot(m.pct)}`
}

export function CabStage({ block, width, height, active, onActive }: { block: Block; width: number; height: number; active: 1 | 2; onActive: (n: 1 | 2) => void }) {
  const g = gearInfo(block.gear)
  const photo = usePhoto(block.gear)
  const spk = useMemo(() => (g?.pedal ? cabSpeakers(g.pedal) : []), [g])
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; n: 1 | 2; group: string; dx: number; dy: number; spk: number } | null>(null)
  const wheel = useRef<{ group: string; t: number } | null>(null)
  const [live, setLive] = useState(false)
  if (!g || !spk.length) return <div className="cab-room" style={{ width, height }} />

  const ppi = Math.min((width - 48) / g.widthIn, (height - 40) / g.heightIn, 200)
  const W = g.widthIn * ppi
  const H = g.heightIn * ppi
  const rad = (d: number) => (d * Math.PI) / 180
  const mics = ([1, 2] as const)
    .map((n) => {
      const m = micState(block, spk.length, n)
      const s = spk[m.spk]
      return { n, m, cx: s.x * W + Math.cos(rad(m.dir)) * (m.pct / 100) * s.r * W, cy: s.y * H + Math.sin(rad(m.dir)) * (m.pct / 100) * s.r * W }
    })
    .filter((x) => x.m.on)
  const cur = mics.find((x) => x.n === active) ?? mics[0]
  const headOf = (cm: number, model: MicModel) => Math.max(9, 0.63 * ppi) * model.size * (1 + ((cm - 2) / 28) * 0.4)
  const k = (key: Parameters<typeof micKey>[1]) => micKey(cur.n, key)

  const place = (px: number, py: number, n: 1 | 2, keep?: number) => {
    const inside = spk.findIndex((q) => Math.hypot(px - q.x * W, py - q.y * H) <= q.r * W)
    const i = inside >= 0 ? inside : (keep ?? nearest(spk, px / W, py / H, W, H))
    const q = spk[i]
    const dx = px - q.x * W
    const dy = py - q.y * H
    const pct = Math.round(clamp((Math.hypot(dx, dy) / (q.r * W)) * 100, 0, 100))
    const prev = micState(block, spk.length, n)
    const dir = pct ? Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) : prev.dir
    return { [micKey(n, 'Spk')]: i, [micKey(n, 'X')]: pct, [micKey(n, 'Dir')]: dir }
  }

  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  const nudge = (ax: number, ay: number) => {
    const s = spk[cur.m.spk]
    const step = s.r * W * 0.05
    setCabMic({ ...place(cur.cx + ax * step, cur.cy + ay * step, cur.n, cur.m.spk), [k('Spk')]: cur.m.spk }, `mic-key:${block.id}:${cur.n}`)
  }
  const distance = (d: number, group: string) => setCabMic({ [k('Cm')]: clamp(Math.round((cur.m.cm + d) * 2) / 2, 2, 30) }, group)
  const reset = () => setCabMic(home(cur.n))
  const where = micWhere(block, cur.n)

  return (
    <div className="cab-room" style={{ width, height }}>
      <div
        ref={box}
        className={`mic-photo${live ? ' live' : ''}${block.on ? '' : ' off'}`}
        style={{ width: W, height: H }}
        role="slider"
        tabIndex={0}
        aria-label={`마이크 ${cur.n} 위치`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={cur.m.pct}
        aria-valuetext={`${micModel(cur.m.model).name}, ${where}, 그릴에서 ${cur.m.cm} cm, 축 ${cur.m.angle}도`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const [px, py] = local(e)
          const hit = [...mics].sort((a, b) => (a.n === active ? -1 : b.n === active ? 1 : 0)).find((x) => Math.hypot(px - x.cx, py - x.cy) <= headOf(x.m.cm, micModel(x.m.model)) * 1.3)
          const t = hit ?? cur
          if (t.n !== active) onActive(t.n)
          drag.current = { id: e.pointerId, n: t.n, group: newGesture(), dx: hit ? px - t.cx : 0, dy: hit ? py - t.cy : 0, spk: t.m.spk }
          e.currentTarget.setPointerCapture(e.pointerId)
          setLive(true)
          if (!hit) {
            const next = place(px, py, t.n)
            drag.current.spk = next[micKey(t.n, 'Spk')]
            setCabMic(next, drag.current.group)
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || d.id !== e.pointerId) return
          const [px, py] = local(e)
          const next = place(px - d.dx, py - d.dy, d.n, d.spk)
          d.spk = next[micKey(d.n, 'Spk')]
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
          const key = e.key
          if (key === 'ArrowLeft') nudge(-1, 0)
          else if (key === 'ArrowRight') nudge(1, 0)
          else if (key === 'ArrowUp') nudge(0, -1)
          else if (key === 'ArrowDown') nudge(0, 1)
          else if (key === 'PageUp' || key === '-') distance(-1, `mic-cm:${block.id}`)
          else if (key === 'PageDown' || key === '=' || key === '+') distance(1, `mic-cm:${block.id}`)
          else if (key === 'Tab' || key === 'Escape') return
          else if (/^[1-9]$/.test(key) && Number(key) <= spk.length) setCabMic({ [k('Spk')]: Number(key) - 1 })
          else if (key === 'Home' || key === '0') reset()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
        onContextMenu={(e) =>
          menuFromEvent(e, [
            { label: cur.n === 1 ? 'IR 녹음 위치로' : '처음 위치로', hint: '더블클릭', run: reset },
            '-',
            ...spk.map((_, i) => ({ label: `스피커 ${i + 1}`, checked: i === cur.m.spk, run: () => setCabMic({ [k('Spk')]: i }) })),
          ])
        }
      >
        {!photo.dead && <img src={photo.src} onError={photo.onError} alt="" draggable={false} />}
        <svg width={W} height={H} aria-hidden="true">
          <defs>
            <pattern id="mic-holes" width="2.4" height="2.4" patternUnits="userSpaceOnUse">
              <circle cx="1.2" cy="1.2" r="0.55" fill="rgba(20,20,22,0.55)" />
            </pattern>
          </defs>
          <g className="xray">
            {spk.map((q, i) => (
              <g key={i} className={mics.some((x) => x.m.spk === i) ? 'cur' : undefined}>
                <circle cx={q.x * W} cy={q.y * H} r={q.r * W} />
                <circle cx={q.x * W} cy={q.y * H} r={q.r * W * 0.72} className="fold" />
                <circle cx={q.x * W} cy={q.y * H} r={q.r * W * 0.24} />
              </g>
            ))}
          </g>
          {[...mics].sort((a, b) => (a.n === active ? 1 : 0) - (b.n === active ? 1 : 0)).map((x) => (
            <MicDrawing key={x.n} n={x.n} x={x.cx} y={x.cy} angle={x.m.angle} cm={x.m.cm} head={headOf(x.m.cm, micModel(x.m.model))} model={micModel(x.m.model)} H={H} dim={x.n !== active && mics.length > 1} badge={mics.length > 1} />
          ))}
        </svg>
      </div>
    </div>
  )
}

function MicDrawing({ n, x, y, angle, cm, head, model, H, dim, badge }: { n: number; x: number; y: number; angle: number; cm: number; head: number; model: MicModel; H: number; dim: boolean; badge: boolean }) {
  const lift = 1.5 + (cm - 2) * 0.55
  const rad = (angle * Math.PI) / 180
  const id = `m${n}`
  const rx = head * Math.cos(rad * 0.6)
  const rect = model.head === 'rect'
  return (
    <g className={`mic${dim ? ' dim' : ''}`}>
      <defs>
        <radialGradient id={`${id}-mesh`} cx="40%" cy="35%" r="75%">
          <stop offset="0" stopColor={model.mesh[0]} />
          <stop offset="0.55" stopColor={model.mesh[1]} />
          <stop offset="1" stopColor={model.mesh[2]} />
        </radialGradient>
        <linearGradient id={`${id}-body`} x1="0" x2="1">
          <stop offset="0" stopColor={model.body[0]} />
          <stop offset="0.35" stopColor={model.body[1]} />
          <stop offset="0.6" stopColor={model.body[0]} />
          <stop offset="1" stopColor="#101112" />
        </linearGradient>
        <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={1 + lift * 0.35} />
        </filter>
      </defs>
      <g filter={`url(#${id}-soft)`} opacity={Math.max(0.22, 0.6 - cm * 0.012)}>
        <g transform={`translate(${x + lift} ${y + lift * 0.8}) rotate(${-angle})`}>
          {rect ? <rect x={-rx} y={-head} width={rx * 2} height={head * 2} rx={head * 0.25} fill="#000" /> : <circle r={head} fill="#000" />}
          <rect x={-head * 0.62} y={0} width={head * 1.24} height={head * 3.4} rx={head * 0.5} fill="#000" />
        </g>
      </g>
      <g transform={`translate(${x} ${y}) rotate(${-angle})`}>
        <rect x={-head * 0.16} y={head * 3.2} width={head * 0.32} height={H} fill={`url(#${id}-body)`} opacity="0.9" />
        <rect x={-head * 0.62} y={0} width={head * 1.24} height={head * 3.5} rx={head * 0.55} fill={`url(#${id}-body)`} />
        <rect x={-head * 0.62} y={head * 0.95} width={head * 1.24} height={head * 0.22} fill="#5b5e62" opacity="0.6" />
        {rect ? (
          <>
            <rect x={-rx} y={-head} width={rx * 2} height={head * 2} rx={head * 0.25} fill={`url(#${id}-mesh)`} />
            <rect x={-rx} y={-head} width={rx * 2} height={head * 2} rx={head * 0.25} fill="url(#mic-holes)" />
            <rect x={-rx + 0.6} y={-head + 0.6} width={rx * 2 - 1.2} height={head * 2 - 1.2} rx={head * 0.22} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
          </>
        ) : (
          <>
            <ellipse rx={rx} ry={head} fill={`url(#${id}-mesh)`} />
            <ellipse rx={rx} ry={head} fill="url(#mic-holes)" />
            <ellipse rx={rx - 0.6} ry={head - 0.6} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
          </>
        )}
      </g>
      {badge && (
        <g transform={`translate(${x + head * 0.9} ${y - head * 0.9})`}>
          <circle r={8} className="mic-badge" />
          <text textAnchor="middle" dy="3.5" className="mic-badge-t">
            {n}
          </text>
        </g>
      )}
    </g>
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
