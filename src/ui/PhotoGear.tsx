import { useSyncExternalStore } from 'react'
import type { Control } from '../gear/catalog'
import type { ParamDef } from '../gear/types'
import { controlIds, inertReason, mainBypass, photoAngle, pointerAngle } from '../gear/params'
import { blockParams, gearInfo, gearTitle, type GearInfo } from '../gear/model'
import { fmt, isStepped } from '../gear/format'
import { usePhoto } from '../gear/photo'
import { useKnobInput } from './knobInput'
import type { Block } from '../model/types'

interface Geo {
  W: number
  H: number
  src: string
}

const ledColors = new Map<string, string[]>()
const ledSubs = new Set<() => void>()

function sampleLeds(id: string, src: string, leds: Control[]) {
  if (ledColors.has(id)) return
  ledColors.set(id, [])
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    try {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(img, 0, 0)
      ledColors.set(
        id,
        leds.map((l) => {
          const r = Math.max(2, ((l.d ?? 0.04) * c.width) / 2)
          const x0 = Math.max(0, Math.round(l.x * c.width - r))
          const y0 = Math.max(0, Math.round(l.y * c.height - r))
          const d = g.getImageData(x0, y0, Math.max(1, Math.min(c.width - x0, Math.round(r * 2))), Math.max(1, Math.min(c.height - y0, Math.round(r * 2)))).data
          let best = 0
          let col = ''
          for (let i = 0; i < d.length; i += 4) {
            const mx = Math.max(d[i], d[i + 1], d[i + 2])
            const sat = mx ? (mx - Math.min(d[i], d[i + 1], d[i + 2])) / mx : 0
            if (sat * mx > best) {
              best = sat * mx
              const k = 255 / Math.max(1, mx)
              col = `rgb(${Math.round(d[i] * k)}, ${Math.round(d[i + 1] * k)}, ${Math.round(d[i + 2] * k)})`
            }
          }
          return best > 90 ? col : ''
        }),
      )
      ledSubs.forEach((f) => f())
    } catch {
      ledColors.set(id, [])
    }
  }
  img.src = src
}

function useLedColors(id: string, src: string, leds: Control[]) {
  useSyncExternalStore(
    (f) => {
      ledSubs.add(f)
      return () => ledSubs.delete(f)
    },
    () => ledColors.get(id),
  )
  if (leds.length && src && !ledColors.has(id)) sampleLeds(id, src, leds)
  return ledColors.get(id) ?? []
}

function crop(g: Geo, cx: number, cy: number, w: number, h: number): React.CSSProperties {
  return {
    width: w,
    height: h,
    backgroundImage: `url("${g.src}")`,
    backgroundSize: `${g.W}px ${g.H}px`,
    backgroundPosition: `${-(cx - w / 2)}px ${-(cy - h / 2)}px`,
  }
}

type Set = (id: string, v: number, group: string) => void

function PhotoKnob({ g, c, d, value, set, name, hole = 0, top = false, live }: { g: Geo; c: Control; d: ParamDef; value: number; set: Set; name: string; hole?: number; top?: boolean; live: boolean }) {
  const k = useKnobInput({ def: d, value, onChange: (v, grp) => set(d.id, v, grp), disabled: !live })
  const n = d.max - d.min + 1
  const steps = isStepped(d) && n >= 3
  const t = (value - d.min) / (d.max - d.min || 1)
  const cx = c.x * g.W
  const cy = c.y * g.H
  const rect = !c.d && c.w && c.h
  const D = rect ? 0 : (c.d ?? 0.18) * g.W * 0.9
  const w = rect ? c.w! * g.W : D
  const h = rect ? c.h! * g.H : D
  const hit = Math.max(24, w, h)
  const rot = pointerAngle(c, t, steps ? n : undefined) - photoAngle(c, steps ? n : undefined)
  const mask = hole > 0 ? `radial-gradient(circle closest-side, transparent ${Math.round(hole * 100) - 2}%, #000 ${Math.round(hole * 100) + 3}%, #000 86%, transparent 100%)` : undefined
  return (
    <div
      ref={k.ref as React.RefObject<HTMLDivElement>}
      className={`pk${k.dragging ? ' dragging' : ''}${live ? '' : ' passive'}`}
      style={{ left: cx - hit / 2, top: cy - hit / 2, width: hit, height: hit, zIndex: top ? 3 : 2 }}
      role={live ? 'slider' : undefined}
      tabIndex={live ? 0 : undefined}
      aria-label={`${name} ${d.label}`}
      aria-valuemin={d.min}
      aria-valuemax={d.max}
      aria-valuenow={value}
      aria-valuetext={fmt(d, value)}
      {...(live ? k.handlers : {})}
    >
      {!rect && <span className="pk-cap" style={{ ...crop(g, cx, cy, D, D), left: (hit - D) / 2, top: (hit - D) / 2, transform: `rotate(${rot}deg)`, ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}) }} />}
      {live && (
        <span className={`pk-bubble num${cy < hit / 2 + 28 ? ' below' : ''}${k.bubble ? ' visible' : ''}`}>
          {d.label} {fmt(d, value)}
        </span>
      )}
    </div>
  )
}

function PhotoSwitch({ g, c, d, value, set, live }: { g: Geo; c: Control; d: ParamDef; value: number; set: Set; live: boolean }) {
  const next = () => set(d.id, value >= d.max ? d.min : value + 1, `sw:${Date.now()}`)
  const n = d.max - d.min + 1
  const i = Math.round(value - d.min)
  const opt = d.options?.[i]
  const cx = c.x * g.W
  const cy = c.y * g.H
  if (!c.d && c.w && c.h) {
    const w = Math.max(c.w * g.W, 12)
    const h = Math.max(c.h * g.H, 12)
    return (
      <button className="psw side" tabIndex={-1} style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h }} aria-label={`${d.label} ${opt ?? value}`} disabled={!live} onPointerDown={(e) => live && e.stopPropagation()} onClick={(e) => (e.stopPropagation(), next())} />
    )
  }
  const D = Math.max((c.d ?? 0.07) * g.W, 12)
  const at = typeof c.value === 'number' ? c.value : 0
  const pos = (k: number) => (n === 3 ? [1, 0, -1][k] : n === 2 ? (k ? -1 : 1) : 1 - (2 * k) / Math.max(1, n - 1))
  const flip = pos(i) / pos(at) || 0
  const sy = Math.abs(flip) < 0.2 ? 0.22 : flip
  return (
    <button
      className={`psw${i !== at ? ' moved' : ''}`}
      tabIndex={-1}
      style={{ left: cx - D / 2, top: cy - D * 0.6, width: D, height: D * 1.2 }}
      aria-label={`${d.label} ${opt ?? value}`}
      disabled={!live}
      onPointerDown={(e) => live && e.stopPropagation()}
      onClick={(e) => (e.stopPropagation(), next())}
    >
      <span className="psw-well" />
      <span className="psw-lever" style={{ ...crop(g, cx, cy, D, D * 1.2), left: 0, top: 0, transform: `scaleY(${sy})` }} />
    </button>
  )
}

function PhotoButton({ g, c, d, value, set, live }: { g: Geo; c: Control; d: ParamDef; value: number; set: Set; live: boolean }) {
  const w = c.w ? c.w * g.W : (c.d ?? 0.08) * g.W
  const h = c.h ? c.h * g.H : (c.d ?? 0.08) * g.W
  const cx = c.x * g.W
  const cy = c.y * g.H
  return (
    <button
      className={`pbtn${value ? ' on' : ''}${c.d && !c.w ? ' round' : ''}`}
      tabIndex={-1}
      style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h }}
      aria-pressed={Boolean(value)}
      aria-label={d.label}
      disabled={!live}
      onPointerDown={(e) => live && e.stopPropagation()}
      onClick={(e) => (e.stopPropagation(), set(d.id, value ? 0 : 1, `btn:${Date.now()}`))}
    >
      <span className="pbtn-cap" style={{ ...crop(g, cx, cy, w, h), left: 0, top: 0 }} />
    </button>
  )
}

function PhotoSlider({ g, c, d, value, set, live, treadle }: { g: Geo; c: Control; d: ParamDef; value: number; set: Set; live: boolean; treadle?: boolean }) {
  const vertical = treadle || c.orientation !== 'horizontal'
  const k = useKnobInput({ def: d, value, onChange: (v, grp) => set(d.id, v, grp), axis: vertical ? 'vertical' : 'horizontal', disabled: !live })
  const tw = (c.w ?? (treadle ? 0.8 : 0.05)) * g.W
  const th = (c.h ?? (treadle ? 0.7 : 0.2)) * g.H
  const t = (value - d.min) / (d.max - d.min || 1)
  const cx = c.x * g.W
  const cy = c.y * g.H
  if (treadle)
    return (
      <div
        ref={k.ref as React.RefObject<HTMLDivElement>}
        className="ptread"
        tabIndex={live ? 0 : undefined}
        aria-valuemin={d.min}
        aria-valuemax={d.max}
        aria-valuetext={fmt(d, value)}
        role={live ? 'slider' : undefined}
        aria-label={d.label}
        aria-valuenow={value}
        style={{ left: cx - tw / 2, top: cy - th / 2, width: tw, height: th, background: `linear-gradient(180deg, rgba(255,255,255,${(0.1 * t).toFixed(3)}), rgba(0,0,0,${(0.28 * (1 - t)).toFixed(3)}) 45%, rgba(0,0,0,${(0.32 * t).toFixed(3)}))` }}
        {...(live ? k.handlers : {})}
      />
    )
  const capH = vertical ? Math.min(th * 0.2, tw * 1.25) : tw
  const capW = vertical ? tw * 1.15 : Math.min(tw * 0.2, th * 1.25)
  const travel = (vertical ? th : tw) - (vertical ? capH : capW)
  const off = (t - 0.5) * travel
  const patch = crop(g, cx, cy, capW, capH)
  return (
    <div ref={k.ref as React.RefObject<HTMLDivElement>} className="psl" tabIndex={live ? 0 : undefined} aria-valuemin={d.min} aria-valuemax={d.max} aria-valuetext={fmt(d, value)} role={live ? 'slider' : undefined} aria-label={d.label} aria-valuenow={value} style={{ left: cx - tw / 2, top: cy - th / 2, width: tw, height: th }} {...(live ? k.handlers : {})}>
      <span className="psl-cap" style={{ ...patch, left: tw / 2 - capW / 2, top: th / 2 - capH / 2, transform: vertical ? `translateY(${-off}px)` : `translateX(${off}px)` }} />
    </div>
  )
}

function Led({ g, c, lit, color }: { g: Geo; c: Control; lit: boolean; color?: string }) {
  const D = Math.max((c.d ?? 0.04) * g.W, 5)
  return <span className={`pled${lit ? ' lit' : ''}`} style={{ left: c.x * g.W - D / 2, top: c.y * g.H - D / 2, width: D, height: D, '--led': c.color || color || '#ff3b2f' } as React.CSSProperties} />
}

export function photoSize(g: GearInfo, ppi: number) {
  const W = Math.max(1, Math.round(g.widthIn * ppi))
  const H = Math.max(1, Math.round(g.heightIn * ppi))
  return { W, H }
}

export interface PhotoGearProps {
  block: Block
  ppi: number
  onParam: Set
  onToggle: () => void
  live?: boolean
  board?: boolean
  fit?: { w: number; h: number }
}

// The CEB-3 catalog has no photo controls. Only rate and depth are modeled.
const bassChorusControls: Control[] = [
  { type: 'knob', label: 'RATE', param: 'rate', x: .612, y: .155, d: .149, angle: -20 },
  { type: 'knob', label: 'DEPTH', param: 'depth', x: .839, y: .154, d: .149, angle: 0 },
  { type: 'led', label: 'CHECK', param: 'on', x: .504, y: .056, d: .043 },
  { type: 'footswitch', label: 'BYPASS', param: 'bypass', x: .505, y: .766, w: .84, h: .304 },
]

export function PhotoGear({ block, ppi, onParam, onToggle, live = true, board = false }: PhotoGearProps) {
  const g = gearInfo(block.gear)
  const { src, dead, onError } = usePhoto(g?.kind === 'box' ? '' : block.gear)
  const pedal = g?.pedal
  const annotated = pedal && !pedal.controls?.length && block.gear === 'boss-ceb3' ? { ...pedal, controls: bassChorusControls } : pedal
  const controls = annotated?.controls ?? []
  const leds = controls.filter((c) => c.type === 'led')
  const ledCol = useLedColors(block.gear, g?.kind === 'box' || dead ? '' : src, leds)
  if (!g) return <div className="gear-missing" style={{ width: 2.9 * ppi, height: 5 * ppi }} />
  const { W, H } = photoSize(g, ppi)
  const title = gearTitle(block)
  if (g.kind === 'box') return <BoxGear W={W} H={H} label={title.name} amp={block.gear === 'box:amp'} on={block.on} />
  if (dead)
    return (
      <div className="gear-missing" style={{ width: W, height: H }}>
        <span>{title.name}</span>
      </div>
    )
  const geo: Geo = { W, H, src }
  const bp = blockParams(block)
  const defs = new Map(bp.defs.map((d) => [d.id, d]))
  const ids = controlIds(annotated!)
  const main = mainBypass(annotated!)
  const ring = new Map<Control, number>()
  const inner = new Set<Control>()
  for (const a of controls)
    for (const o of controls)
      if (a !== o && a.type === 'knob' && o.type === 'knob' && a.d && o.d && o.d > a.d && Math.abs(a.x - o.x) < 0.012 && Math.abs(a.y - o.y) * (H / W) < 0.012) {
        ring.set(o, Math.max(ring.get(o) ?? 0, a.d / o.d))
        inner.add(a)
      }
  const name = `${title.brand} ${title.name}`.trim()
  const knobLive = (c: Control) => live && (c.d ?? 0.18) * W * 0.9 >= (board ? 10 : 14)
  return (
    <div className="pg" style={{ width: W, height: H }}>
      <img className="pg-photo" src={src} onError={onError} alt={name} width={W} height={H} draggable={false} decoding="async" />
      {controls.map((c, i) => {
        const id = ids[i]
        const d0 = id ? defs.get(id) : undefined
        const fixed = d0 ? inertReason(d0.id, bp.roles[d0.id] ?? d0.id, d0.options) : null
        if (fixed) return null
        const d = d0
        const value = id && d ? (block.values[id] ?? d.default) : 0
        switch (c.type) {
          case 'led': {
            if (block.gear === 'strymon-bigsky') {
              const typeLamp = leds.indexOf(c)
              const lit = c.param?.startsWith('type_led') ? typeLamp === Math.round(block.values.type ?? 0) : c.param === 'on_a'
              return <Led key={i} g={geo} c={c} lit={lit && block.on} color={c.param === 'on_a' ? '#aee75a' : '#83ed65'} />
            }
            if (main.has(c) || !c.param) return main.has(c) ? <Led key={i} g={geo} c={c} lit={block.on} color={ledCol[leds.indexOf(c)]} /> : null
            return <Led key={i} g={geo} c={c} lit={block.on} color={ledCol[leds.indexOf(c)]} />
          }
          case 'footswitch':
            if (main.has(c) || !d) {
              if (board) return null
              const round = !c.w && c.d
              const w = round ? Math.max(c.d! * W, 20) : (c.w ?? 0.4) * W
              const h = round ? w : (c.h ?? 0.2) * H
              return <button key={i} className="pfoot" tabIndex={-1} style={{ left: c.x * W - w / 2, top: c.y * H - h / 2, width: w, height: h, borderRadius: round ? '50%' : 4 }} aria-label={`${name} 켜기/끄기`} onPointerDown={(e) => live && e.stopPropagation()} onClick={(e) => { if (!live) return; e.stopPropagation(); onToggle() }} />
            }
            return <PhotoButton key={i} g={geo} c={c} d={d} value={value} set={onParam} live={live} />
          case 'knob':
            return d ? <PhotoKnob key={i} g={geo} c={c} d={d} value={value} set={onParam} name={name} hole={ring.get(c)} top={inner.has(c)} live={knobLive(c)} /> : null
          case 'switch':
            if (!d) return null
            return d.kind === 'knob' ? <PhotoKnob key={i} g={geo} c={c} d={d} value={value} set={onParam} name={name} live={knobLive(c)} /> : <PhotoSwitch key={i} g={geo} c={c} d={d} value={value} set={onParam} live={live} />
          case 'button':
            return d ? <PhotoButton key={i} g={geo} c={c} d={d} value={value} set={onParam} live={live} /> : null
          case 'slider':
            return d ? <PhotoSlider key={i} g={geo} c={c} d={d} value={value} set={onParam} live={live} /> : null
          case 'treadle':
            return d ? <PhotoSlider key={i} g={geo} c={c} d={d} value={value} set={onParam} live={live} treadle /> : null
          default:
            return null
        }
      })}
    </div>
  )
}

function BoxGear({ W, H, label, amp, on }: { W: number; H: number; label: string; amp: boolean; on: boolean }) {
  return (
    <div className={`boxgear${amp ? ' amp' : ''}`} style={{ width: W, height: H }}>
      <span className={`boxgear-led${on ? ' lit' : ''}`} />
      <span className="dymo" style={{ fontSize: Math.max(8, Math.min(14, W / 12)) }}>
        {label}
      </span>
    </div>
  )
}
