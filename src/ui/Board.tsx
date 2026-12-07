import { useState } from 'react'
import type { BlockState, AssetStatus } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { getModel } from '../audio/models'
import { Pedal } from './Pedal'
import { PhotoPedal } from './PhotoPedal'

export type Zone = 'pre' | 'loop'

export const DRAG_MIME = 'application/x-rig-pedal'

function Cable() {
  return (
    <svg className="cable" viewBox="0 0 40 64" aria-hidden>
      <path d="M9 21 C 17 21, 11 52, 20 52 C 29 52, 23 21, 31 21" />
      <rect className="cable-plug" x="0" y="17.5" width="10" height="7" rx="1.5" />
      <rect className="cable-plug" x="30" y="17.5" width="10" height="7" rx="1.5" />
    </svg>
  )
}

export function Board({
  zone,
  blocks,
  statuses,
  assets,
  hotkeys,
  onToggle,
  onParam,
  onRemove,
  onMove,
  onAdd,
  onPickAsset,
  label,
  startLabel,
  endLabel,
  ppi,
}: {
  ppi: number
  zone: Zone
  blocks: BlockState[]
  statuses: Record<string, AssetStatus>
  assets: (id?: string) => AssetRef | undefined
  hotkeys?: string[]
  onToggle: (uid: string) => void
  onParam: (uid: string, id: string, v: number) => void
  onRemove: (uid: string) => void
  onMove: (uid: string, zone: Zone, index: number) => void
  onAdd: (zone: Zone) => void
  onPickAsset: (uid: string) => void
  label: string
  startLabel: string
  endLabel: string
}) {
  const [dragUid, setDragUid] = useState<string | null>(null)
  const [mark, setMark] = useState<number | null>(null)

  const over = (e: React.DragEvent, i: number) => {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setMark(e.clientX < r.left + r.width / 2 ? i : i + 1)
  }
  const drop = (e: React.DragEvent) => {
    const uid = e.dataTransfer.getData(DRAG_MIME)
    e.preventDefault()
    if (uid && mark !== null) onMove(uid, zone, mark)
    setMark(null)
    setDragUid(null)
  }

  return (
    <section
      className={`board board-${zone}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_MIME)) return
        e.preventDefault()
        if (blocks.length === 0) setMark(0)
      }}
      onDragLeave={(e) => {
        if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setMark(null)
      }}
      onDrop={drop}
    >
      <div className="board-label">{label}</div>
      <div className="board-row">
        <div className="jack-end start">
          <span className="plug" />
          <span>{startLabel}</span>
        </div>
        <Cable />
        {blocks.map((b, i) => {
          const def = getModel(b.model)
          if (!def) return null
          const Comp = def.pedal ? PhotoPedal : Pedal
          return (
            <div key={b.uid} className="slot" onDragOver={(e) => over(e, i)}>
              {mark === i && <div className="drop-mark" />}
              <Comp
                ppi={ppi}
                b={b}
                def={def}
                hotkey={hotkeys?.[i]}
                asset={assets(b.asset)}
                status={statuses[b.uid]}
                dragging={dragUid === b.uid}
                onToggle={() => onToggle(b.uid)}
                onParam={(id, v) => onParam(b.uid, id, v)}
                onRemove={() => onRemove(b.uid)}
                onPickAsset={() => onPickAsset(b.uid)}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_MIME, b.uid)
                  e.dataTransfer.effectAllowed = 'move'
                  setDragUid(b.uid)
                }}
                onDragEnd={() => {
                  setDragUid(null)
                  setMark(null)
                }}
              />
              {i === blocks.length - 1 && mark === blocks.length && <div className="drop-mark after" />}
              <Cable />
            </div>
          )
        })}
        {blocks.length === 0 && mark === 0 && <div className="drop-mark" />}
        <button className="add-pedal" onClick={() => onAdd(zone)}>
          <span className="tape">＋ 페달 추가</span>
        </button>
        <Cable />
        <div className="jack-end end">
          <span className="plug" />
          <span>{endLabel}</span>
        </div>
      </div>
    </section>
  )
}
