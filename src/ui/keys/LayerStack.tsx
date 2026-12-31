import * as A from '../../app/actions'
import { useApp } from '../../app/store'
import { INSTRUMENT, INSTRUMENTS } from '../../keys/instruments'
import { MAX_LAYERS, type Layer } from '../../model/types'
import { isMac } from '../../platform'
import { menuFromEvent, openMenu, type MenuItem } from '../ContextMenu'
import { Icon } from '../Icon'
import { KEYS, span } from './layout'

const isWhite = KEYS.filter((k) => !k.black)

/** Opens the list of instruments under a button. */
export function instrumentMenu(e: React.MouseEvent, run: (kind: Layer['kind']) => void, current?: Layer['kind']) {
  const r = e.currentTarget.getBoundingClientRect()
  openMenu(r.left, r.bottom + 4, INSTRUMENTS.map((i) => ({ label: i.name, checked: i.kind === current, run: () => run(i.kind) })))
}

export function layerMenu(l: Layer, count: number): MenuItem[] {
  return [
    { label: l.on ? '끄기' : '켜기', hint: 'B', run: () => A.toggleBlocks([l.id]) },
    { label: '악기 바꾸기', sub: INSTRUMENTS.map((i) => ({ label: i.name, checked: i.kind === l.kind, run: () => A.changeLayer(l.id, i.kind) })) },
    { label: '건반 전체로 넓히기', disabled: l.lo === 0 && l.hi === 127, run: () => A.setLayer(l.id, { lo: 0, hi: 127 }, '건반 범위') },
    { label: '복제', hint: `${isMac ? '⌘' : 'Ctrl+'}D`, disabled: count >= MAX_LAYERS, run: () => A.duplicate([l.id]) },
    { label: '처음 값으로', run: () => A.resetBlock(l.id) },
    '-',
    { label: '빼기', hint: isMac ? '⌫' : 'Delete', disabled: count < 2, run: () => A.removeSelected([l.id]) },
  ]
}

/** Layers play side by side, so they stack at the head of the chain instead of following one another. */
export function LayerStack({ layers, selected, height }: { layers: Layer[]; selected: string[]; height: number }) {
  const add = layers.length < MAX_LAYERS
  const row = Math.min(44, Math.floor((height - 20 - (add ? 28 : 0) - (layers.length - 1) * 4) / layers.length))
  const linking = useApp((s) => s.ui.linking !== null)
  return (
    <div className="layers" role="group" aria-label="악기" data-low={row < 38 || undefined} style={{ '--row': `${row}px` } as React.CSSProperties}>
      {layers.map((l) => {
        const { left, width } = span(l.lo, l.hi)
        const name = INSTRUMENT[l.kind].name
        return (
          <div key={l.id} className={`layer${selected[0] === l.id ? ' signal-block primary' : ''}`} data-on={l.on} data-selected={selected.includes(l.id)} onContextMenu={(e) => {
            A.select(l.id)
            menuFromEvent(e, layerMenu(l, layers.length))
          }}>
            <button className="layer-led" role="switch" aria-checked={l.on} aria-label={`${name} 켜기`} data-tip={l.on ? '끄기' : '켜기'} onClick={() => A.toggleBlocks([l.id])} />
            <button className="layer-pick signal-select" aria-pressed={selected.includes(l.id)} disabled={linking} onClick={() => { A.clearSlot(); A.select(l.id) }}>
              <strong>{name}</strong>
              <span className="layer-reach" aria-hidden="true">
                {isWhite.map((k) => <i key={k.note} data-in={k.left + k.width / 2 > left && k.left + k.width / 2 < left + width} />)}
              </span>
            </button>
          </div>
        )
      })}
      {add && (
        <button className="layer-add" aria-label="악기 겹치기" data-tip="악기 겹치기" aria-haspopup="menu" onClick={(e) => instrumentMenu(e, A.addLayer)}><Icon name="plus" size={14} /></button>
      )}
    </div>
  )
}
