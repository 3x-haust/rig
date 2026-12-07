import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { BlockState, AssetStatus, Patch } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import type { CatalogPedal } from '../audio/catalog'
import { PEDAL_BY_ID } from '../audio/catalog'
import { getModel } from '../audio/models'
import { PhotoPedal } from '../ui/PhotoPedal'
import { Pedal } from '../ui/Pedal'
import { AmpHead, Cabinet } from '../ui/Amp'
import { blockInfo, shortName, type Zone } from './blocks'
import { standInModel, useGearStamp, useStandIn } from './standin'

const MIME = 'application/x-rig-block'
const CONTROL = '.pk, .psw, .pbtn, .psl, .ptread, .pfoot, .pstrip, button, input, .knob, [role="slider"]'
const GAP = 26
const LINK = 10
const CAP = 22
const TOP = 18
const ENDS = 2 * 34 + 24
const AMP_H = 4.2
const CAB_H = 5.4
const PEDAL_MAX = 6
const MIN_W = 40

type Slot = 'pre' | 'loop' | 'amp' | 'cab'

interface Props {
  patch: Patch
  sel: string
  powered: boolean
  assets: (id?: string) => AssetRef | undefined
  statuses: Record<string, AssetStatus>
  onSelect: (uid: string) => void
  onToggle: (uid: string) => void
  onParam: (uid: string, id: string, v: number) => void
  onAdd: (zone: Zone, at: number) => void
  onMove: (uid: string, zone: Zone, at: number) => void
  onRemove: (uid: string) => void
  onZoom: (uid: string) => void
  onSound: (uid: string) => void
}

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setBox({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  return [ref, box] as const
}

function Scaled({ w, h, children }: { w: number; h: number; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null)
  const [nat, setNat] = useState({ w: 1, h: 1 })
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const ro = new ResizeObserver(() => setNat({ w: el.offsetWidth || 1, h: el.offsetHeight || 1 }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const s = Math.min(w / nat.w, h / nat.h)
  return (
    <div className="rv-scaled" style={{ width: w, height: h }}>
      <div ref={inner} className="rv-scaled-in" style={{ transform: `translate(-50%, -50%) scale(${s})` }}>
        {children}
      </div>
    </div>
  )
}

/** Size in inch-like units at ppi 1, and the factor that shrinks amps, cabs and long pedals to sit in one row. */
function sizeOf(p: CatalogPedal | undefined, slot: Slot): { w: number; h: number; k: number } {
  if (!p) return slot === 'amp' ? { w: 9, h: 3.8, k: 1 } : slot === 'cab' ? { w: CAB_H, h: CAB_H, k: 1 } : { w: 2.9, h: 5, k: 1 }
  const w = p.widthIn
  const h = (p.widthIn * p.px[1]) / p.px[0]
  const k = slot === 'amp' || p.kind === 'amp' ? AMP_H / h : slot === 'cab' || p.kind === 'cab' ? CAB_H / h : h > PEDAL_MAX ? PEDAL_MAX / h : 1
  return { w: w * k, h: h * k, k }
}

export function RigView(props: Props) {
  const { patch, sel, assets, statuses, powered } = props
  const [area, box] = useBox<HTMLDivElement>()
  const [drag, setDrag] = useState<string | null>(null)
  const [mark, setMark] = useState<{ zone: Zone; at: number } | null>(null)
  useGearStamp()
  const ampAsset = assets(patch.amp.asset)
  const cabAsset = assets(patch.cab.asset)
  const ampPhoto = useStandIn(patch.amp, ampAsset)
  const cabPhoto = useStandIn(patch.cab, cabAsset)
  const stomps = [...patch.pre, ...patch.loop]

  const photoOf = (b: BlockState, slot: Slot): { p?: CatalogPedal; stand?: string } => {
    const def = getModel(b.model)
    if (def?.pedal) return { p: def.pedal }
    const stand = slot === 'amp' ? ampPhoto : slot === 'cab' ? cabPhoto : null
    const p = stand ? PEDAL_BY_ID.get(stand) : undefined
    return p ? { p, stand: stand! } : {}
  }

  const items: { b: BlockState; slot: Slot; i: number; p?: CatalogPedal; stand?: string; w: number; h: number; k: number }[] = [
    ...patch.pre.map((b, i) => ({ b, slot: 'pre' as Slot, i })),
    { b: patch.amp, slot: 'amp' as Slot, i: 0 },
    { b: patch.cab, slot: 'cab' as Slot, i: 0 },
    ...patch.loop.map((b, i) => ({ b, slot: 'loop' as Slot, i })),
  ].map((x) => {
    const ph = photoOf(x.b, x.slot)
    return { ...x, ...ph, ...sizeOf(ph.p, x.slot) }
  })

  const fit = (list: typeof items, h: number, gaps: number, link: number) => {
    if (!list.length) return Infinity
    const room = box.w - 24 - ENDS - gaps * GAP - link
    let wide = list
    let ppi = room / list.reduce((a, x) => a + x.w, 0)
    for (let k = 0; k < 3; k++) {
      wide = list.filter((x) => x.w * ppi >= MIN_W)
      ppi =
        (room - (list.length - wide.length) * MIN_W) /
        Math.max(
          0.1,
          wide.reduce((a, x) => a + x.w, 0),
        )
    }
    return Math.min((h - CAP - TOP - 10) / Math.max(...list.map((x) => x.h)), ppi)
  }
  const head = items.filter((x) => x.slot === 'pre')
  const tail = items.filter((x) => x.slot !== 'pre')
  const one = fit(items, box.h, patch.pre.length + patch.loop.length + 2, LINK)
  const two = Math.min(fit(head, box.h / 2, patch.pre.length + 1, 0), fit(tail, box.h / 2, patch.loop.length + 1, LINK))
  const split = head.length > 1 && two > one * 1.04
  const ppi = box.w ? Math.max(6, Math.min(72, split ? two : one)) : 0

  const dropOn = (e: React.DragEvent, zone: Zone, at: number) => {
    if (!e.dataTransfer.types.includes(MIME)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (mark?.zone !== zone || mark.at !== at) setMark({ zone, at })
  }
  const drop = (e: React.DragEvent) => {
    const uid = e.dataTransfer.getData(MIME)
    e.preventDefault()
    if (uid && mark) props.onMove(uid, mark.zone, mark.at)
    setMark(null)
    setDrag(null)
  }

  const gap = (zone: Zone, at: number) => (
    <div key={`g-${zone}-${at}`} className={`rv-gap${mark?.zone === zone && mark.at === at ? ' mark' : ''}`} style={{ width: GAP }} onDragOver={(e) => dropOn(e, zone, at)} onDrop={drop}>
      <button className="rv-add" onClick={() => props.onAdd(zone, at)} title={zone === 'pre' ? '여기에 페달 넣기 (앰프 앞)' : '여기에 이펙트 넣기 (FX 루프)'} aria-label="블록 넣기">
        +
      </button>
    </div>
  )

  const block = (x: (typeof items)[number]) => {
    const { b, slot, i, p, stand, w, h, k } = x
    const def = getModel(b.model)
    if (!def) return null
    const asset = assets(b.asset)
    const info = blockInfo(b, asset)
    const st = statuses[b.uid]
    const movable = slot === 'pre' || slot === 'loop'
    const n = movable ? stomps.indexOf(b) : -1
    const W = Math.round(w * ppi)
    const H = Math.round(h * ppi)
    const toggle = () => props.onToggle(b.uid)
    const param = (id: string, v: number) => props.onParam(b.uid, id, v)
    let body: ReactNode
    if (p && stand) {
      const s = standInModel(stand, b, def)
      body = s ? (
        <PhotoPedal
          b={s.view}
          def={s.def}
          ppi={ppi * k}
          asset={asset}
          status={st}
          onToggle={toggle}
          onParam={(id, v) => {
            const r = s.back(id, v)
            if (r) param(r[0], r[1])
          }}
          bare
        />
      ) : null
    } else if (p) body = <PhotoPedal b={b} def={def} ppi={ppi * k} asset={asset} status={st} onToggle={toggle} onParam={param} onPickAsset={() => props.onSound(b.uid)} bare />
    if (!body)
      body = (
        <Scaled w={W} h={H}>
          {slot === 'amp' ? (
            <AmpHead b={b} asset={asset} status={st} powered={powered} onParam={param} onToggle={toggle} onPick={() => props.onSound(b.uid)} />
          ) : slot === 'cab' ? (
            <Cabinet b={b} asset={asset} status={st} onParam={param} onToggle={toggle} onPick={() => props.onSound(b.uid)} />
          ) : (
            <Pedal b={b} def={def} asset={asset} status={st} onToggle={toggle} onParam={param} onPickAsset={() => props.onSound(b.uid)} />
          )}
        </Scaled>
      )
    const name = info.name
    return (
      <div
        key={b.uid}
        className={`rv-b${b.on ? '' : ' off'}${b.uid === sel ? ' sel' : ''}${drag === b.uid ? ' dragging' : ''}${st?.state === 'error' ? ' err' : ''}`}
        style={{ width: Math.max(W, MIN_W) }}
        onPointerDownCapture={(e) => {
          e.currentTarget.draggable = movable && !(e.target as Element).closest(CONTROL)
          if (b.uid !== sel) props.onSelect(b.uid)
        }}
        onDoubleClick={(e) => !(e.target as Element).closest(CONTROL) && props.onZoom(b.uid)}
        onDragStart={(e) => {
          if (!movable) {
            e.preventDefault()
            return
          }
          e.dataTransfer.setData(MIME, b.uid)
          e.dataTransfer.effectAllowed = 'move'
          setDrag(b.uid)
        }}
        onDragEnd={() => {
          setDrag(null)
          setMark(null)
        }}
        onDragOver={(e) => {
          if (!movable) return
          const r = e.currentTarget.getBoundingClientRect()
          dropOn(e, slot, e.clientX < r.left + r.width / 2 ? i : i + 1)
        }}
        onDrop={movable ? drop : undefined}
      >
        <div className="rv-cell">
          <div className="rv-frame" style={{ width: W, height: H }}>
            {body}
            {movable && (
              <button className="rv-x" onClick={() => props.onRemove(b.uid)} title="빼기" aria-label={`${name} 빼기`}>
                ×
              </button>
            )}
          </div>
        </div>
        <div className="rv-cap" style={{ height: CAP }}>
          <button
            className={`rv-led${b.on ? ' on' : ''}`}
            style={{ '--c': info.color } as React.CSSProperties}
            onClick={toggle}
            title={b.on ? '끄기' : '켜기'}
            aria-label={`${name} ${b.on ? '끄기' : '켜기'}`}
          />
          {n >= 0 && n < 10 && <i className="rv-key">{(n + 1) % 10}</i>}
          <span className="rv-name" title={`${info.brand} ${name}`}>
            {st?.state === 'loading' ? '불러오는 중' : st?.state === 'error' ? '오류' : shortName(name, 18)}
          </span>
        </div>
      </div>
    )
  }

  const pre = items.filter((x) => x.slot === 'pre')
  const loop = items.filter((x) => x.slot === 'loop')
  const zone = (z: Zone, list: typeof items, label: string) => (
    <div className={`rv-zone rv-${z}`}>
      <span className="rv-zone-label" style={{ top: 0 }}>
        {label}
      </span>
      {gap(z, 0)}
      {list.flatMap((x) => [block(x), gap(z, x.i + 1)])}
    </div>
  )

  const mid = (
    <div className="rv-zone rv-mid">
      {block(items.find((x) => x.slot === 'amp')!)}
      <span className="rv-link" style={{ width: LINK }} />
      {block(items.find((x) => x.slot === 'cab')!)}
    </div>
  )

  return (
    <div
      className={`rv${split ? ' split' : ''}`}
      ref={area}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setMark(null)}
      style={{ '--top': `${TOP}px`, '--cap': `${CAP}px` } as React.CSSProperties}
    >
      {ppi > 0 && (
        <>
          <div className="rv-row">
            <span className="rv-end">IN</span>
            {zone('pre', pre, '앰프 앞')}
            {split && <span className="rv-end rv-wrap">앰프로</span>}
            {!split && mid}
            {!split && zone('loop', loop, 'FX 루프')}
            {!split && <span className="rv-end">OUT</span>}
          </div>
          {split && (
            <div className="rv-row">
              <span className="rv-end rv-wrap">이어서</span>
              {mid}
              {zone('loop', loop, 'FX 루프')}
              <span className="rv-end">OUT</span>
            </div>
          )}
        </>
      )}
    </div>
  )
}
