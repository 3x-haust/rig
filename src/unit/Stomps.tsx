import type { BlockState, AssetStatus } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { getModel } from '../audio/models'
import { usePhoto } from '../ui/PhotoPedal'
import { blockInfo } from './blocks'

function Photo({ id }: { id: string }) {
  const { src, onError } = usePhoto(id)
  return <img className="st-photo" src={src} onError={onError} alt="" draggable={false} />
}

export function Stomps({
  stomps,
  sel,
  assets,
  statuses,
  onToggle,
  onSelect,
  onAdd,
}: {
  stomps: BlockState[]
  sel: string
  assets: (id?: string) => AssetRef | undefined
  statuses: Record<string, AssetStatus>
  onToggle: (uid: string) => void
  onSelect: (uid: string) => void
  onAdd: () => void
}) {
  const list = stomps.slice(0, 10)
  if (!list.length)
    return (
      <div className="st st-empty">
        <p>켜고 끌 페달이 없어요.</p>
        <button className="lcd-btn" onClick={onAdd}>
          페달 넣기
        </button>
      </div>
    )
  const cols = list.length <= 5 ? list.length : Math.ceil(list.length / 2)
  return (
    <div className="st" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
      {list.map((b, i) => {
        const info = blockInfo(b, assets(b.asset))
        const def = getModel(b.model)
        const st = statuses[b.uid]
        return (
          <button
            key={b.uid}
            className={`st-tile${b.on ? ' on' : ''}${b.uid === sel ? ' sel' : ''}`}
            style={{ '--c': info.color } as React.CSSProperties}
            onClick={() => {
              onToggle(b.uid)
              onSelect(b.uid)
            }}
            title={`${info.name} 켜기/끄기 (${(i + 1) % 10})`}
          >
            <span className="st-keys">
              {i < 6 && <b>{String.fromCharCode(65 + i)}</b>}
              <span>키 {(i + 1) % 10}</span>
            </span>
            {def?.pedal ? <Photo id={def.pedal.id} /> : <span className="st-photo none" />}
            <span className="st-name">{info.name}</span>
            <span className="st-sub">
              <i className="st-led" />
              {st?.state === 'error' ? '오류' : b.on ? '켜짐' : '꺼짐'} · {info.subKo}
            </span>
          </button>
        )
      })}
    </div>
  )
}
