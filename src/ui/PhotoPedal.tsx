import { useState, useSyncExternalStore } from 'react'
import type { ModelDef, ParamDef } from '../audio/types'
import type { BlockState, AssetStatus } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { photoUrls, type CatalogPedal, type Control } from '../audio/catalog'
import { fmt, useDrag, Knob } from './Knob'
import { controlIds, mainBypass, photoAngle, pointerAngle } from '../audio/families'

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

const shown = (p: ParamDef, v: number) => (p.options?.length ? (p.options[Math.round(v - p.min)] ?? '') : fmt(p, v))

function PhotoKnob({ g, c, p, value, onChange, hole = 0, top = false }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void; hole?: number; top?: boolean }) {
  const { active, handlers } = useDrag(p, value, onChange)
  const n = p.max - p.min + 1
  const steps = p.step === 1 && n >= 3
  const t = (value - p.min) / (p.max - p.min || 1)
  const cx = c.x * g.W
  const cy = c.y * g.H
  const rect = !c.d && c.w && c.h
  const D = rect ? 0 : (c.d ?? 0.18) * g.W * 0.9
  const w = rect ? c.w! * g.W : D
  const h = rect ? c.h! * g.H : D
  const rot = pointerAngle(c, t, steps ? n : undefined) - photoAngle(c, steps ? n : undefined)
  const mask = hole > 0 ? `radial-gradient(circle closest-side, transparent ${Math.round(hole * 100) - 2}%, #000 ${Math.round(hole * 100) + 3}%, #000 86%, transparent 100%)` : undefined
  return (
    <div
      className={`pk${active ? ' active' : ''}${rect ? ' side' : ''}`}
      style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h, zIndex: top ? 3 : undefined }}
      role="slider"
      aria-label={p.label}
      aria-valuemin={p.min}
      aria-valuemax={p.max}
      aria-valuenow={value}
      aria-valuetext={shown(p, value)}
      tabIndex={0}
      onKeyDown={(e) => {
        const s = p.step ?? (p.max - p.min) / 100
        const d = steps ? 1 : s * 5
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(p.max, value + d))
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(p.min, value - d))
      }}
      {...handlers}
    >
      {!rect && <span className="pk-cap" style={{ ...crop(g, cx, cy, D, D), left: 0, top: 0, transform: `rotate(${rot}deg)`, ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}) }} />}
      <span className="pk-tag" style={{ top: h + 3 }}>
        <b>{p.label}</b> {shown(p, value)}
      </span>
    </div>
  )
}

function PhotoSwitch({ g, c, p, value, onChange }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void }) {
  if (!c.d && c.w && c.h) {
    const w = c.w * g.W
    const h = c.h * g.H
    const opt = p.options?.[Math.round(value - p.min)]
    return (
      <button
        className="psw side"
        style={{ left: c.x * g.W - w / 2, top: c.y * g.H - h / 2, width: w, height: h }}
        aria-label={`${p.label} ${opt ?? value}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onChange(value >= p.max ? p.min : value + 1)
        }}
      >
        <span className="pk-tag" style={{ top: h + 3 }}>
          <b>{p.label}</b> {opt ?? (value ? 'ON' : 'OFF')}
        </span>
      </button>
    )
  }
  const D = Math.max((c.d ?? 0.07) * g.W, 12)
  const n = p.max - p.min + 1
  const at = typeof c.value === 'number' ? c.value : 0
  const i = Math.round(value - p.min)
  const pos = (k: number) => (n === 3 ? [1, 0, -1][k] : n === 2 ? (k ? -1 : 1) : 1 - (2 * k) / Math.max(1, n - 1))
  const flip = pos(i) / pos(at) || 0
  const sy = Math.abs(flip) < 0.2 ? 0.22 : flip
  const opt = p.options?.[i]
  const cx = c.x * g.W
  const cy = c.y * g.H
  return (
    <button
      className={`psw${i !== at ? ' moved' : ''}`}
      style={{ left: cx - D / 2, top: cy - D * 0.6, width: D, height: D * 1.2 }}
      title={`${p.label}${opt ? ` · ${opt}` : ''}`}
      aria-label={`${p.label} ${opt ?? value}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onChange(value >= p.max ? p.min : value + 1)
      }}
    >
      <span className="psw-well" />
      <span className="psw-lever" style={{ ...crop(g, cx, cy, D, D * 1.2), left: 0, top: 0, transform: `scaleY(${sy})` }} />
      <span className="pk-tag" style={{ top: D * 1.2 + 3 }}>
        <b>{p.label}</b> {opt ?? (value ? 'ON' : 'OFF')}
      </span>
    </button>
  )
}

function PhotoButton({ g, c, p, value, onChange }: { g: Geo; c: Control; p: ParamDef; value: number; onChange: (v: number) => void }) {
  const w = c.w ? c.w * g.W : (c.d ?? 0.08) * g.W
  const h = c.h ? c.h * g.H : (c.d ?? 0.08) * g.W
  const cx = c.x * g.W
  const cy = c.y * g.H
  return (
    <button
      className={`pbtn${value ? ' on' : ''}${c.d && !c.w ? ' round' : ''}`}
      style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h }}
      title={`${p.label} ${value ? 'ON' : 'OFF'}`}
      aria-pressed={Boolean(value)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onChange(value ? 0 : 1)
      }}
    >
      <span className="pbtn-cap" style={{ ...crop(g, cx, cy, w, h), left: 0, top: 0 }} />
      <span className="pk-tag" style={{ top: h + 3 }}>
        <b>{p.label}</b> {value ? 'ON' : 'OFF'}
      </span>
    </button>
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
      style={{ left: c.x * g.W - D / 2, top: c.y * g.H - D / 2, width: D, height: D, '--led': c.color || color || '#ff3b2f' } as React.CSSProperties}
    />
  )
}

function Footswitch({ g, c, onToggle, label }: { g: Geo; c: Control; onToggle: () => void; label: string }) {
  const round = !c.w && c.d
  const w = round ? Math.max(c.d! * g.W, 26) : (c.w ?? 0.4) * g.W
  const h = round ? w : (c.h ?? 0.2) * g.H
  const cx = c.x * g.W
  const cy = c.y * g.H
  return (
    <button
      className={`pfoot${round ? ' round' : ''}`}
      style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h }}
      aria-label={`${label} 켜기/끄기`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      <span className="pfoot-cap" style={{ ...crop(g, cx, cy, w, h), left: 0, top: 0 }} />
    </button>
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
  bare?: boolean
}

const CONTROL = '.pk, .psw, .pbtn, .psl, .ptread, .pfoot, .pstrip, button, .dymo'

export function sourceLabel(def: ModelDef, b: BlockState, asset?: AssetRef, status?: AssetStatus) {
  if (status?.state === 'loading') return '불러오는 중…'
  if (status?.state === 'error') return status.message ?? '오류'
  if (b.asset && asset?.kind === 'nam' && def.pedal && !def.pedal.captures.length && b.asset === def.defaultAsset) return `비슷한 소리 · ${asset.maker ? `${asset.maker} ` : ''}${asset.name}`
  if (b.asset && asset?.kind === 'ir' && def.pedal?.kind === 'cab' && b.asset === def.defaultAsset) return `비슷한 IR · ${asset.name}`
  if (b.asset && asset?.kind === 'nam') return `캡처 · ${asset.format ?? 'NAM'}`
  if (b.asset && asset?.kind === 'ir') return `IR · ${asset.name}`
  return def.pedal?.captures.length ? `회로 · 캡처 ${def.pedal.captures.length}` : '회로'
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
  const ids = controlIds(p)
  const main = mainBypass(p)
  const isMainBypass = (c: Control) => main.has(c)
  const ring = new Map<Control, number>()
  const inner = new Set<Control>()
  for (const a of controls)
    for (const o of controls)
      if (a !== o && a.type === 'knob' && o.type === 'knob' && a.d && o.d && o.d > a.d && Math.abs(a.x - o.x) < 0.012 && Math.abs(a.y - o.y) * (g.H / g.W) < 0.012) {
        ring.set(o, Math.max(ring.get(o) ?? 0, (a.d * 0.9) / (o.d * 0.9)))
        inner.add(a)
      }
  const leds = controls.filter((c) => c.type === 'led')
  const ledCol = useLedColors(p.id, src, leds)
  const hasFoot = controls.some((c) => c.type === 'footswitch' && isMainBypass(c))
  const strip = !p.controls && !props.bare
  const gear = p.kind === 'amp' || p.kind === 'cab'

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
        {!gear && !hasFoot && !controls.some((c) => c.type === 'treadle') && (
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
        {controls.map((c, i) => {
          const id = ids[i]
          const pd = id ? params.get(id) : undefined
          const set = (v: number) => id && onParam(id, v)
          const value = id ? (b.params[id] ?? pd?.default ?? 0) : 0
          switch (c.type) {
            case 'led':
              if (isMainBypass(c)) return <Led key={i} g={g} c={c} lit={ledOn} color={ledCol[leds.indexOf(c)]} />
              {
                const suf = (c.param ?? '').replace(/^(on|bypass)_?/, '')
                const j = controls.findIndex((x) => x.type === 'footswitch' && x !== c && (x.param ?? '').replace(/^(on|bypass)_?/, '') === suf && ids[controls.indexOf(x)])
                const fid = j >= 0 ? ids[j] : undefined
                const lit = ledOn && (!fid || (b.params[fid] ?? params.get(fid)?.default ?? 1) >= 0.5)
                return c.param ? <Led key={i} g={g} c={c} lit={lit} color={ledCol[leds.indexOf(c)]} /> : null
              }
            case 'footswitch':
              if (isMainBypass(c) || !pd) return <Footswitch key={i} g={g} c={c} onToggle={onToggle} label={p.name} />
              return <PhotoButton key={i} g={g} c={c} p={pd} value={value} onChange={set} />
            case 'knob':
              return pd ? <PhotoKnob key={i} g={g} c={c} p={pd} value={value} onChange={set} hole={ring.get(c)} top={inner.has(c)} /> : null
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
