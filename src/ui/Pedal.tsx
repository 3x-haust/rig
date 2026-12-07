import { useState } from 'react'
import type { ModelDef } from '../audio/types'
import type { BlockState, AssetStatus } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { Knob, MiniSlider, Toggle } from './Knob'

export interface PedalProps {
  b: BlockState
  def: ModelDef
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
  preview?: boolean
  ppi?: number
}

const CONTROL = '.knob, .mini, .toggle, .foot, button, .asset-strip'

export function Pedal(props: PedalProps) {
  const { b, def, onToggle, onParam, onRemove, onPickAsset, asset, status, hotkey, preview } = props
  const look = def.look
  const [canDrag, setCanDrag] = useState(false)
  const modelKnobs = (status?.info?.params ?? []).map((mp, i) => ({ id: `m${i}`, label: (asset?.conditioning?.[i] ?? mp.name).toUpperCase().slice(0, 8), min: 0, max: 10, default: mp.default * 10, step: 0.1 }))
  const knobs = [...def.params.filter((p) => (p.kind ?? 'knob') === 'knob'), ...modelKnobs]
  const minis = def.params.filter((p) => p.kind === 'mini')
  const toggles = def.params.filter((p) => p.kind === 'switch')
  const knobSize = look.style === 'boss' ? (knobs.length > 3 ? 32 : 38) : knobs.length > 3 ? 34 : knobs.length === 1 ? 52 : 42
  const style = {
    '--body': look.body,
    '--body2': look.body2 ?? look.body,
    '--ink': look.ink,
    '--led': look.led ?? '#ff2a1f',
  } as React.CSSProperties
  const ledOn = b.on && (!status || status.state !== 'error')

  return (
    <div
      className={`pedal pedal-${look.style}${b.on ? ' on' : ''}${props.dragging ? ' dragging' : ''}${preview ? ' preview' : ''}`}
      style={style}
      draggable={!preview && canDrag}
      onPointerDown={(e) => setCanDrag(!(e.target as Element).closest(CONTROL))}
      onDragStart={props.onDragStart}
      onDragEnd={props.onDragEnd}
      title={`${def.brand} ${def.name} — ${def.blurb}`}
    >
      <div className="screw tl" />
      <div className="screw tr" />
      {look.style !== 'boss' && <div className="screw bl" />}
      {look.style !== 'boss' && <div className="screw br" />}
      {onRemove && !preview && (
        <button className="pedal-x" onClick={onRemove} aria-label="페달 빼기" title="보드에서 빼기">
          ×
        </button>
      )}
      {look.style === 'boss' ? (
        <div className="boss-top">
          <div className={`led${ledOn ? ' lit' : ''}`} />
          <div className="boss-knobs">
            {knobs.map((p) => (
              <Knob key={p.id} p={p} value={b.params[p.id]} onChange={(v) => onParam(p.id, v)} look={look.knob} size={knobSize} ink={look.ink} />
            ))}
          </div>
          {minis.length > 0 && (
            <div className="minis">
              {minis.map((p) => (
                <MiniSlider key={p.id} p={p} value={b.params[p.id]} onChange={(v) => onParam(p.id, v)} ink={look.ink} />
              ))}
            </div>
          )}
          <div className="boss-name">
            <span className="boss-title">{look.title}</span>
            <span className="boss-model">{look.sub}</span>
          </div>
        </div>
      ) : (
        <div className="stomp-top">
          <div className="stomp-knobs" data-n={knobs.length}>
            {knobs.map((p) => (
              <Knob key={p.id} p={p} value={b.params[p.id] ?? p.default} onChange={(v) => onParam(p.id, v)} look={look.knob} size={knobSize} ink={look.ink} />
            ))}
          </div>
          {toggles.length > 0 && (
            <div className="toggles">
              {toggles.map((p) => (
                <Toggle key={p.id} p={p} value={b.params[p.id]} onChange={(v) => onParam(p.id, v)} ink={look.ink} />
              ))}
            </div>
          )}
          <div className={`stomp-logo logo-${look.logo ?? 'block'}`}>
            <span className="stomp-title">{look.title}</span>
            <span className="stomp-sub">{look.sub}</span>
          </div>
          {def.asset && (
            <button className="asset-strip" onClick={onPickAsset} title="파일 바꾸기">
              {status?.state === 'loading' ? '불러오는 중…' : status?.state === 'error' ? `⚠ ${status.message ?? '오류'}` : asset ? asset.name : '＋ 파일 넣기'}
            </button>
          )}
          <div className={`led${ledOn ? ' lit' : ''}`} />
        </div>
      )}
      {look.style === 'boss' ? (
        <button
          className="foot boss-pedal"
          onClick={(e) => {
            e.stopPropagation()
            onToggle()
          }}
          aria-pressed={b.on}
          aria-label={`${def.name} 켜기/끄기`}
        >
          <span className="boss-rubber" />
          <span className="boss-brand">{def.brand}</span>
        </button>
      ) : (
        <div className="stomp-bottom">
          <button
            className="foot stomp-switch"
            onClick={(e) => {
              e.stopPropagation()
              onToggle()
            }}
            aria-pressed={b.on}
            aria-label={`${def.name} 켜기/끄기`}
          />
          <div className="stomp-brand">{def.brand}</div>
        </div>
      )}
      {hotkey && <div className="hotkey">{hotkey}</div>}
    </div>
  )
}
