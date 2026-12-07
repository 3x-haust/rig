import { useState, useSyncExternalStore } from 'react'
import type { ModelDef, ParamDef } from '../audio/types'
import type { BlockState, AssetStatus } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { photoUrls, type CatalogPedal, type Control } from '../audio/catalog'
import { fmt, useDrag, Knob } from './Knob'

const failed = new Map<string, number>()
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

export function usePhoto(id: string) {
  const urls = photoUrls(id)
  const i = useSyncExternalStore(subscribe, () => failed.get(id) ?? 0)
  return {
    src: urls[Math.min(i, urls.length - 1)],
    onError: () => {
      const n = (failed.get(id) ?? 0) + 1
      if (n < urls.length) {
        failed.set(id, n)
        listeners.forEach((f) => f())
      }
    },
  }
}

const ledColors = new Map<string, string[]>()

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
      const out = leds.map((l) => {
        const r = Math.max(2, ((l.d ?? 0.04) * c.width) / 2)
        const x0 = Math.max(0, Math.round(l.x * c.width - r))
        const y0 = Math.max(0, Math.round(l.y * c.height - r))
        const w = Math.max(1, Math.min(c.width - x0, Math.round(r * 2)))
        const h = Math.max(1, Math.min(c.height - y0, Math.round(r * 2)))
        const d = g.getImageData(x0, y0, w, h).data
        let best = 0
        let col = ''
        for (let i = 0; i < d.length; i += 4) {
          const [R, G, B] = [d[i], d[i + 1], d[i + 2]]
          const mx = Math.max(R, G, B)
          const mn = Math.min(R, G, B)
          const sat = mx ? (mx - mn) / mx : 0
          const score = sat * mx
          if (score > best) {
            best = score
            const k = 255 / Math.max(1, mx)
            col = `rgb(${Math.round(R * k)}, ${Math.round(G * k)}, ${Math.round(B * k)})`
          }
        }
        return best > 90 ? col : ''
      })
      ledColors.set(id, out)
      listeners.forEach((f) => f())
    } catch {
      ledColors.set(id, [])
    }
  }
  img.src = src
}

function useLedColors(id: string, src: string, leds: Control[]) {
  useSyncExternalStore(subscribe, () => ledColors.get(id))
  if (leds.length && !ledColors.has(id)) sampleLeds(id, src, leds)
  return ledColors.get(id) ?? []
}

export function pedalSize(p: CatalogPedal, ppi: number) {
  const W = Math.round(p.widthIn * ppi)
  const H = Math.round((W * p.px[1]) / p.px[0])
  return { W, H }
}

const SWEEP = 300

interface Geo {
  W: number
  H: number
  src: string
}

function crop(g: Geo, cx: number, cy: number, w: number, h: number): React.CSSProperties {
  return {
    left: cx - w / 2,
    top: cy - h / 2,
    width: w,
    height: h,
    backgroundImage: `url("${g.src}")`,
    backgroundSize: `${g.W}px ${g.H}px`,
    backgroundPosition: `${-(cx - w / 2)}px ${-(cy - h / 2)}px`,
  }
}

function PhotoKnob({ g, c, p, value, onChange }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void }) {
  const { active, handlers } = useDrag(p, value, onChange)
  const D = (c.d ?? 0.18) * g.W * 0.86
  const t = (value - p.min) / (p.max - p.min || 1)
  const steps = p.step === 1 && p.max - p.min >= 3
  const angle = steps ? (t - 0.5) * Math.min(SWEEP, (p.max - p.min) * 36) : (t - 0.5) * SWEEP
  return (
    <div
      className={`pk${active ? ' active' : ''}`}
      style={{ ...crop(g, c.x * g.W, c.y * g.H, D, D), transform: `rotate(${angle}deg)` }}
      role="slider"
      aria-label={p.label}
      aria-valuemin={p.min}
      aria-valuemax={p.max}
      aria-valuenow={value}
      tabIndex={0}
      title={`${p.label} ${steps && p.options?.length ? p.options[Math.round(value)] ?? '' : fmt(p, value)}`}
      onKeyDown={(e) => {
        const s = p.step ?? (p.max - p.min) / 100
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(p.max, value + (steps ? 1 : s * 5)))
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(p.min, value - (steps ? 1 : s * 5)))
      }}
      {...handlers}
    >
      {active && <span className="pk-tag" style={{ transform: `rotate(${-angle}deg)` }}>{steps && p.options?.length ? p.options[Math.round(value)] : fmt(p, value)}</span>}
    </div>
  )
}

function PhotoSwitch({ g, c, p, value, onChange }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void }) {
  const D = Math.max((c.d ?? 0.07) * g.W, 12)
  const n = p.max - p.min + 1
  const sy = n === 3 ? [1, 0.28, -1][Math.round(value)] : value ? -1 : 1
  const opt = p.options?.[Math.round(value)]
  return (
    <button
      className="psw"
      style={{ ...crop(g, c.x * g.W, c.y * g.H, D, D * 1.15), transform: `scaleY(${sy})` }}
      title={`${p.label}${opt ? ` · ${opt}` : ''}`}
      aria-label={`${p.label} ${opt ?? value}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onChange(value >= p.max ? p.min : value + 1)
      }}
    />
  )
}

function PhotoButton({ g, c, p, value, onChange }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void }) {
  const w = c.w ? c.w * g.W : (c.d ?? 0.08) * g.W
  const h = c.h ? c.h * g.H : (c.d ?? 0.08) * g.W
  return (
    <button
      className={`pbtn${value ? ' on' : ''}${c.d && !c.w ? ' round' : ''}`}
      style={{ left: c.x * g.W - w / 2, top: c.y * g.H - h / 2, width: w, height: h }}
      title={p.label}
      aria-pressed={Boolean(value)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onChange(value ? 0 : 1)
      }}
    />
  )
}

function PhotoSlider({ g, c, p, value, onChange }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void }) {
  const drag = useDrag(p, value, onChange)
  const tw = (c.w ?? 0.05) * g.W
  const th = (c.h ?? 0.2) * g.H
  const vertical = c.orientation !== 'horizontal'
  const capH = vertical ? Math.min(th * 0.2, tw * 1.25) : tw
  const capW = vertical ? tw * 1.15 : Math.min(tw * 0.2, th * 1.25)
  const t = (value - p.min) / (p.max - p.min || 1)
  const cx = c.x * g.W
  const cy = c.y * g.H
  const travel = (vertical ? th : tw) - (vertical ? capH : capW)
  const off = (t - 0.5) * travel
  const patch = crop(g, cx, cy, capW, capH)
  const shift = vertical ? capH * 1.6 : capW * 1.6
  return (
    <div
      className={`psl${drag.active ? ' active' : ''}`}
      style={{ left: cx - tw / 2, top: cy - th / 2, width: tw, height: th }}
      role="slider"
      aria-label={p.label}
      aria-valuenow={value}
      title={`${p.label} ${fmt(p, value)}`}
      {...drag.handlers}
    >
      <span
        className="psl-patch"
        style={{
          left: tw / 2 - capW / 2,
          top: th / 2 - capH / 2,
          width: capW,
          height: capH,
          backgroundImage: patch.backgroundImage,
          backgroundSize: patch.backgroundSize,
          backgroundPosition: vertical ? `${-(cx - capW / 2)}px ${-(cy - capH / 2 - shift)}px` : `${-(cx - capW / 2 - shift)}px ${-(cy - capH / 2)}px`,
        }}
      />
      <span
        className="psl-cap"
        style={{
          left: tw / 2 - capW / 2,
          top: th / 2 - capH / 2,
          width: capW,
          height: capH,
          backgroundImage: patch.backgroundImage,
          backgroundSize: patch.backgroundSize,
          backgroundPosition: patch.backgroundPosition,
          transform: vertical ? `translateY(${-off}px)` : `translateX(${off}px)`,
        }}
      />
    </div>
  )
}

function Treadle({ g, c, p, value, onChange }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void }) {
  const drag = useDrag(p, value, onChange)
  const w = (c.w ?? 0.8) * g.W
  const h = (c.h ?? 0.7) * g.H
  const t = (value - p.min) / (p.max - p.min || 1)
  return (
    <div
      className={`ptread${drag.active ? ' active' : ''}`}
      style={{
        left: c.x * g.W - w / 2,
        top: c.y * g.H - h / 2,
        width: w,
        height: h,
        background: `linear-gradient(180deg, rgba(255,255,255,${(0.1 * t).toFixed(3)}), rgba(0,0,0,${(0.28 * (1 - t)).toFixed(3)}) 45%, rgba(0,0,0,${(0.32 * t).toFixed(3)}))`,
      }}
      role="slider"
      aria-label={p.label}
      aria-valuenow={value}
      title="위아래로 끌어 와우 페달 밟기"
      {...drag.handlers}
    />
  )
}

function Led({ g, c, lit, color }: { g: Geo; c: Control; lit: boolean; color?: string }) {
  const D = Math.max((c.d ?? 0.04) * g.W, 6)
  return (
    <span
      className={`pled${lit ? ' lit' : ''}`}
      style={{ left: c.x * g.W - D / 2, top: c.y * g.H - D / 2, width: D, height: D, '--led': color || '#ff3b2f' } as React.CSSProperties}
    />
  )
}

function Footswitch({ g, c, onToggle, label }: { g: Geo; c: Control; onToggle: () => void; label: string }) {
  const round = !c.w && c.d
  const w = round ? Math.max(c.d! * g.W, 26) : (c.w ?? 0.4) * g.W
  const h = round ? w : (c.h ?? 0.2) * g.H
  return (
    <button
      className={`pfoot${round ? ' round' : ''}`}
      style={{ left: c.x * g.W - w / 2, top: c.y * g.H - h / 2, width: w, height: h }}
      aria-label={`${label} 켜기/끄기`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    />
  )
}

export interface PhotoPedalProps {
  b: BlockState
  def: ModelDef
  ppi: number
  onToggle: () => void
  onParam: (id: string, v: number) => void
  onRemove?: () => void
  onPickAsset?: () => void
  asset?: AssetRef
  status?: AssetStatus
  hotkey?: string
  dragging?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragEnd?: () => void
}

const CONTROL = '.pk, .psw, .pbtn, .psl, .ptread, .pfoot, .pstrip, button, .dymo'

export function sourceLabel(def: ModelDef, b: BlockState, asset?: AssetRef, status?: AssetStatus) {
  if (status?.state === 'loading') return '불러오는 중…'
  if (status?.state === 'error') return `! ${status.message ?? '오류'}`
  if (b.asset && asset?.kind === 'nam') return `실제 캡처 · ${asset.format ?? 'NAM'}`
  if (b.asset && asset?.kind === 'ir') return `IR · ${asset.name}`
  return def.pedal?.captures.length ? '회로 · 캡처 있음' : '회로'
}

export function PhotoPedal(props: PhotoPedalProps) {
  const { b, def, ppi, onToggle, onParam, onRemove, onPickAsset, asset, status, hotkey } = props
  const p = def.pedal!
  const { src, onError } = usePhoto(p.id)
  const [canDrag, setCanDrag] = useState(false)
  const { W, H } = pedalSize(p, ppi)
  const g: Geo = { W, H, src }
  const ledOn = b.on && status?.state !== 'error'
  const params = new Map(def.params.map((x) => [x.id, x]))
  const controls = p.controls ?? []
  const used = new Set<string>()
  const idOf = (c: Control) => {
    if (!c.param) return undefined
    let id = c.param
    for (let i = 2; used.has(id); i++) id = `${c.param}_${i}`
    used.add(id)
    return params.has(id) ? id : undefined
  }
  const leds = controls.filter((c) => c.type === 'led')
  const ledCol = useLedColors(p.id, src, leds)
  const hasFoot = controls.some((c) => c.type === 'footswitch' && c.param && /^(bypass|on)/.test(c.param))
  const strip = !p.controls

  return (
    <div className={`pp${b.on ? ' on' : ''}${props.dragging ? ' dragging' : ''}`} title={`${p.brand} ${p.name}`}>
      <div
        className="pp-body"
        style={{ width: W, height: H }}
        draggable={canDrag}
        onPointerDown={(e) => setCanDrag(!(e.target as Element).closest(CONTROL))}
        onDragStart={props.onDragStart}
        onDragEnd={props.onDragEnd}
      >
        <img className="pp-photo" src={src} onError={onError} alt={`${p.brand} ${p.name}`} width={W} height={H} draggable={false} />
        {controls.map((c, i) => {
          const id = c.type === 'led' || c.type === 'display' ? undefined : idOf(c)
          const pd = id ? params.get(id) : undefined
          const set = (v: number) => id && onParam(id, v)
          const value = id ? (b.params[id] ?? pd?.default ?? 0) : 0
          switch (c.type) {
            case 'led':
              return c.param && /^on/.test(c.param) ? <Led key={i} g={g} c={c} lit={ledOn} color={ledCol[leds.indexOf(c)]} /> : null
            case 'footswitch':
              if (!c.param || /^(bypass|on)/.test(c.param) || !pd) return <Footswitch key={i} g={g} c={c} onToggle={onToggle} label={p.name} />
              return <PhotoButton key={i} g={g} c={c} p={pd} value={value} onChange={set} />
            case 'knob':
              return pd ? <PhotoKnob key={i} g={g} c={c} p={pd} value={value} onChange={set} /> : null
            case 'switch':
              if (!pd) return null
              return pd.kind === 'knob' ? (
                <PhotoKnob key={i} g={g} c={c} p={pd} value={value} onChange={set} />
              ) : (
                <PhotoSwitch key={i} g={g} c={c} p={pd} value={value} onChange={set} />
              )
            case 'button':
              return pd ? <PhotoButton key={i} g={g} c={c} p={pd} value={value} onChange={set} /> : null
            case 'slider':
              return pd ? <PhotoSlider key={i} g={g} c={c} p={pd} value={value} onChange={set} /> : null
            case 'treadle':
              return pd ? <Treadle key={i} g={g} c={c} p={pd} value={value} onChange={set} /> : null
            default:
              return null
          }
        })}
        {!hasFoot && !controls.some((c) => c.type === 'treadle') && (
          <button
            className="pfoot zone"
            style={{ left: W * 0.15, top: H * 0.62, width: W * 0.7, height: H * 0.32 }}
            aria-label={`${p.name} 켜기/끄기`}
            onClick={(e) => {
              e.stopPropagation()
              onToggle()
            }}
          />
        )}
        {controls.some((c) => c.type === 'treadle') && (
          <button
            className="pp-tog"
            onClick={(e) => {
              e.stopPropagation()
              onToggle()
            }}
            aria-label={`${p.name} 켜기/끄기`}
            title="켜기/끄기"
          >
            <span className={`pled static${ledOn ? ' lit' : ''}`} />
          </button>
        )}
        {onRemove && (
          <button className="pedal-x" onClick={onRemove} aria-label="페달 빼기" title="보드에서 빼기">
            ×
          </button>
        )}
        {hotkey && <div className="hotkey">{hotkey}</div>}
      </div>
      {strip && def.params.length > 0 && (
        <div className="pstrip" style={{ width: Math.max(W, def.params.length * 34 + 22) }}>
          <span className={`pled static${ledOn ? ' lit' : ''}`} />
          {def.params.map((x) =>
            x.kind === 'switch' || x.kind === 'button' ? null : (
              <Knob key={x.id} p={x} value={b.params[x.id] ?? x.default} onChange={(v) => onParam(x.id, v)} look="chicken" size={22} ink="#d9d4c8" />
            ),
          )}
        </div>
      )}
      <button className={`dymo${status?.state === 'error' ? ' bad' : ''}`} onClick={onPickAsset} title="소리 바꾸기 (캡처 · 회로)">
        {sourceLabel(def, b, asset, status)}
      </button>
    </div>
  )
}
