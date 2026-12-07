import { useState } from 'react'
import type { BlockState, AssetStatus, Patch } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { blockInfo, shortName, type Zone } from './blocks'

const MIME = 'application/x-rig-block'

interface Props {
  patch: Patch
  sel: string
  assets: (id?: string) => AssetRef | undefined
  statuses: Record<string, AssetStatus>
  onSelect: (uid: string) => void
  onToggle: (uid: string) => void
  onAdd: (zone: Zone) => void
  onMove: (uid: string, zone: Zone, index: number) => void
}

export function Chain({ patch, sel, assets, statuses, onSelect, onToggle, onAdd, onMove }: Props) {
  const [drag, setDrag] = useState<string | null>(null)
  const [mark, setMark] = useState<{ zone: Zone; i: number } | null>(null)
  const stomps = [...patch.pre, ...patch.loop]

  const block = (b: BlockState, zone: Zone | 'amp' | 'cab', i: number) => {
    const info = blockInfo(b, assets(b.asset))
    const st = statuses[b.uid]
    const key = zone === 'pre' || zone === 'loop' ? stomps.indexOf(b) : -1
    const movable = zone === 'pre' || zone === 'loop'
    return (
      <div
        key={b.uid}
        className="ch-slot"
        onDragOver={(e) => {
          if (!movable || !e.dataTransfer.types.includes(MIME)) return
          e.preventDefault()
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
          setMark({ zone, i: e.clientX < r.left + r.width / 2 ? i : i + 1 })
        }}
        onDrop={(e) => {
          const uid = e.dataTransfer.getData(MIME)
          e.preventDefault()
          if (uid && mark) onMove(uid, mark.zone, mark.i)
          setMark(null)
          setDrag(null)
        }}
      >
        {movable && mark?.zone === zone && mark.i === i && <span className="ch-mark" />}
        <button
          className={`ch-block${b.on ? ' on' : ''}${b.uid === sel ? ' sel' : ''}${drag === b.uid ? ' dragging' : ''}${st?.state === 'error' ? ' err' : ''}`}
          style={{ '--c': info.color } as React.CSSProperties}
          draggable={movable}
          onDragStart={(e) => {
            e.dataTransfer.setData(MIME, b.uid)
            e.dataTransfer.effectAllowed = 'move'
            setDrag(b.uid)
            onSelect(b.uid)
          }}
          onDragEnd={() => {
            setDrag(null)
            setMark(null)
          }}
          onClick={() => (b.uid === sel ? onToggle(b.uid) : onSelect(b.uid))}
          onDoubleClick={(e) => e.preventDefault()}
          title={`${info.brand} ${info.name} · ${b.uid === sel ? '한 번 더 누르면 켜기/끄기' : '눌러서 고르기'}`}
        >
          {key >= 0 && key < 10 && <i className="ch-key">{(key + 1) % 10}</i>}
          {st?.state === 'loading' && <i className="ch-load" />}
          <b>{shortName(info.name, 11)}</b>
          <span>{info.subKo}</span>
        </button>
        {movable && mark?.zone === zone && mark.i === i + 1 && i === (zone === 'pre' ? patch.pre.length : patch.loop.length) - 1 && <span className="ch-mark after" />}
      </div>
    )
  }

  const zoneEnd = (zone: Zone) => (
    <div
      className="ch-slot"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(MIME)) return
        e.preventDefault()
        setMark({ zone, i: patch[zone].length })
      }}
      onDrop={(e) => {
        const uid = e.dataTransfer.getData(MIME)
        e.preventDefault()
        if (uid) onMove(uid, zone, patch[zone].length)
        setMark(null)
        setDrag(null)
      }}
    >
      {mark?.zone === zone && mark.i === patch[zone].length && patch[zone].length === 0 && <span className="ch-mark" />}
      <button className="ch-add" onClick={() => onAdd(zone)} title={zone === 'pre' ? '앰프 앞에 블록 넣기' : '앰프 뒤(FX 루프)에 블록 넣기'}>
        +
      </button>
    </div>
  )

  return (
    <div className="chain" onDragLeave={(e) => !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node) && setMark(null)}>
      <span className="ch-end">IN</span>
      <div className="ch-zone ch-pre">
        <span className="ch-zone-label">앰프 앞</span>
        {patch.pre.map((b, i) => block(b, 'pre', i))}
        {zoneEnd('pre')}
      </div>
      <div className="ch-zone ch-mid">
        {block(patch.amp, 'amp', 0)}
        {block(patch.cab, 'cab', 0)}
      </div>
      <div className="ch-zone ch-loop">
        <span className="ch-zone-label">FX 루프</span>
        {patch.loop.map((b, i) => block(b, 'loop', i))}
        {zoneEnd('loop')}
      </div>
      <span className="ch-end">OUT</span>
    </div>
  )
}
