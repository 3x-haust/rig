import { T3K_KEY } from '../t3k/config'
import { Fragment, useLayoutEffect, useRef } from 'react'
import * as A from '../app/actions'
import { currentPreset, getState, playingPreset, selection, setUi, useApp } from '../app/store'
import { captionName, gearInfo, gearTitle, pedalNames } from '../gear/model'
import { retrySound } from '../engine/resolve'
import { resetSync } from '../engine/sync'
import { zoneMax } from '../model/ops'
import { chainOf, slotOf, type Block, type Slot, type Zone } from '../model/types'
import { isMac } from '../platform'
import { menuFromEvent, type MenuItem } from './ContextMenu'
import { beginDrag, useDrag } from './drag'
import { Icon } from './Icon'
import { PhotoGear } from './PhotoGear'
import { LayerStack } from './keys/LayerStack'

export function chooseBlock(block: Block, e?: React.MouseEvent | React.PointerEvent) {
  const s = getState()
  const p = currentPreset(s)
  const add = isMac ? e?.metaKey : e?.ctrlKey
  const zone = slotOf(p, block.id)
  if (s.ui.linking !== null) {
    if (zone !== 'pre' && zone !== 'post') return
    const cur = p.stomps[s.ui.linking] ?? []
    const ids = cur.includes(block.id) ? cur.filter(x => x !== block.id) : [...cur, block.id]
    return A.linkFoot(s.ui.linking, e?.shiftKey || add ? ids : [block.id])
  }
  A.clearSlot()
  A.select(block.id, e?.shiftKey ? 'range' : add ? 'add' : 'set')
  setUi({ popover: null })
}

export function dragBlock(e: React.PointerEvent, block: Block) {
  const choose = () => chooseBlock(block, e)
  if (getState().ui.linking !== null) {
    if (e.button === 0) choose()
    return
  }
  beginDrag(e, { kind: 'block', id: block.id, gear: block.gear, label: captionName(block) }, (target, copy) => {
    if (target?.kind === 'remove') A.removeSelected([block.id])
    if (target?.kind === 'gap') A.moveTo(block.id, target.zone, target.at, copy)
  }, choose)
}

function stepPedal(block: Block, d: -1 | 1) {
  const p = currentPreset(getState())
  const zone = slotOf(p, block.id)
  if (zone !== 'pre' && zone !== 'post') return
  const index = p[zone].findIndex(b => b.id === block.id)
  if (d < 0 && index === 0) {
    if (zone === 'post') A.moveTo(block.id, 'pre', p.pre.length)
  } else if (d > 0 && index === p[zone].length - 1) {
    if (zone === 'pre') A.moveTo(block.id, 'post', 0)
  } else A.moveTo(block.id, zone, index + (d < 0 ? -1 : 2))
  requestAnimationFrame(() => document.querySelector<HTMLElement>('#stage-list .signal-block.primary .signal-select')?.focus({ preventScroll: true }))
}

/** Photos share one scale, so a pedal stays small next to a cabinet. Wide units and tall combos are held to the lane. */
function photoSizes(blocks: Block[], lane: number) {
  return new Map(blocks.map(b => {
    const g = gearInfo(b.gear)
    const w = g?.widthIn || 2.9
    const h = g?.heightIn || 5
    const pedal = !g || g.kind === 'pedal'
    const ppi = pedal ? Math.min(lane / Math.max(h, 5.4), (lane * 1.35) / w) : Math.min(lane / h, (lane * 1.9) / w)
    return [b.id, { ppi, w: w * ppi, h: h * ppi }]
  }))
}

export function Stage({ height, width }: { height: number; width: number }) {
  const preset = useApp(playingPreset)
  const sel = useApp(selection)
  const linking = useApp(s => s.ui.linking)
  const errors = useApp(s => s.engine.errors)
  const loading = useApp(s => s.engine.loading)
  const slot = useApp(s => s.ui.slot)
  const drag = useDrag()
  const target = drag?.target
  const list = useRef<HTMLDivElement>(null)
  const order = [...preset.pre, ...preset.post].map(b => b.id).join(',')
  useLayoutEffect(() => {
    list.current?.querySelector('.signal-block.primary')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [sel, order, width])

  // Shrink a long chain to fit the window before letting it scroll.
  const blocks = chainOf(preset)
  const lane = Math.round(height * 0.6)
  const full = [...photoSizes(blocks, lane).values()].reduce((sum, x) => sum + x.w, 0)
  const room = width - 112 - (blocks.length + 1) * 22 - (preset.layers ? 232 : 0)
  const sizes = photoSizes(blocks, lane * Math.max(0.45, Math.min(1, room / (full || 1))))
  const tallest = Math.max(0, ...[...sizes.values()].map(x => x.h))

  const gap = (zone: Zone, at: number) => {
    const full = preset[zone].length >= zoneMax(zone)
    const active = target?.kind === 'gap' && target.zone === zone && target.at === at
    const open = slot?.kind === 'insert' && slot.zone === zone && slot.at === at
    const label = (preset.layers ? '' : zone === 'pre' ? '앰프 앞 ' : '앰프 뒤 ') + (at + 1) + '번째에 넣기'
    const insert = () => A.openSlot({ kind: 'insert', zone, at })
    return (
      <button className="signal-gap" data-gap={zone + ':' + at} data-drop={'gap:' + zone + ':' + at}
        data-active={active || open} aria-label={label} data-tip={full ? '자리가 가득 찼어요' : label}
        disabled={full} onClick={insert} onContextMenu={e => menuFromEvent(e, [
          { label: '여기에 넣기…', disabled: full, run: insert },
          { label: '붙여넣기', disabled: full || !A.hasClip(), run: () => A.pasteAt(zone, at) },
        ])}>
        <Icon name="plus" size={13} />
      </button>
    )
  }

  const unit = (b: Block, zone: Slot) => {
    const stomp = zone === 'pre' || zone === 'post'
    const t = gearTitle(b)
    const size = sizes.get(b.id)!
    const label = zone === 'amp' ? '앰프' : zone === 'cab' ? '캐비닛' : pedalNames[b.caption ?? b.gear] ?? captionName(b)
    const error = errors[b.id] || loading[b.id] === 'error'
    const active = target?.kind === 'block' && target.id === b.id
    const replacing = slot?.kind === 'replace' && slot.id === b.id
    return (
      <div className={'signal-block' + (sel[0] === b.id ? ' primary' : '')} style={{ width: size.w, height: size.h }}
        data-block={b.id} data-slot={zone} data-drop={'block:' + b.id} data-on={b.on} data-replace={active || replacing}
        data-dragging={drag?.payload.kind === 'block' && drag.payload.id === b.id}
        data-loading={loading[b.id] === 'loading'} data-error={!!error}
        data-selected={sel.includes(b.id)}
        onContextMenu={e => {
          if (!sel.includes(b.id)) A.select(b.id)
          menuFromEvent(e, blockMenu(b, zone))
        }}>
        <div className="signal-photo" inert>
          <PhotoGear block={b} ppi={size.ppi} live={false} onParam={() => undefined} onToggle={() => undefined} />
        </div>
        <button className="signal-select"
          aria-pressed={sel.includes(b.id)} aria-label={label + ' · ' + t.name + (b.on ? ' 켜짐' : ' 꺼짐')}
          data-tip={error ? '소리를 다시 불러오기 · ' + t.name : [t.brand, t.name].filter(Boolean).join(' ') + (b.on ? '' : ' · 꺼짐')}
          onPointerDown={e => { if (stomp) dragBlock(e, b) }}
          onClick={e => {
            e.currentTarget.focus({ preventScroll: true })
            if (!stomp || e.detail === 0) chooseBlock(b, e)
            if (error) { retrySound(b); resetSync() }
          }}
          onDoubleClick={() => { if (linking === null) A.toggleBlocks([b.id]) }}
          onKeyDown={e => {
            if (e.altKey && stomp && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
              e.preventDefault()
              stepPedal(b, e.key === 'ArrowLeft' ? -1 : 1)
            }
          }} />
        <button className="signal-led" role="switch" aria-checked={b.on} aria-label={label + ' 켜기'} data-tip={b.on ? '끄기' : '켜기'} tabIndex={-1}
          style={{ top: (tallest + size.h) / 2 + 8 }} onClick={() => A.toggleBlocks([b.id])} />
        {error && <span className="signal-error">다시 받기</span>}
      </div>
    )
  }
  const chain = (zone: Zone) => (
    <>
      {preset[zone].map((b, i) => <Fragment key={b.id}>{gap(zone, i)}{unit(b, zone)}</Fragment>)}
      {gap(zone, preset[zone].length)}
    </>
  )
  return (
    <section id="region-stage" className="signal" style={{ height }} aria-label="신호 순서">
      <span className="signal-end">INSTRUMENT</span>
      <div id="stage-list" ref={list} className="signal-list" role="group" aria-label="체인" data-dragging={!!drag && drag.payload.kind !== 'preset'}
        onWheel={e => {
          if (!e.deltaX && !e.ctrlKey && !e.shiftKey) e.currentTarget.scrollLeft += e.deltaY
        }}>
        {preset.layers ? <LayerStack layers={preset.layers} selected={sel} height={height} /> : <>
          {chain('pre')}
          {unit(preset.amp, 'amp')}
          <span className="signal-wire" />
          {unit(preset.cab, 'cab')}
        </>}
        {chain('post')}
      </div>
      <span className="signal-end out">OUTPUT</span>
      {linking !== null && <span className="link-hint" role="status">발판에 연결할 페달을 누르세요 · Esc 취소</span>}
      {drag?.payload.kind === 'block' && (
        <div className="remove-target" data-remove data-active={target?.kind === 'remove'}>
          <Icon name="close" />여기에 놓으면 빼요
        </div>
      )}
      {drag && drag.payload.kind !== 'preset' && (
        <div className={'drag-ghost' + (target?.kind === 'remove' ? ' remove' : '')} style={{ left: drag.x + 12, top: drag.y + 12 }}>
          {drag.payload.label}
          {target?.kind === 'remove' ? ' · 빼기' : target?.kind === 'block' ? ' · 교체' : target?.kind === 'gap' ?
            (preset.layers ? ' ·' : ' · 앰프 ' + (target.zone === 'pre' ? '앞' : '뒤')) + (drag.copy && drag.payload.kind === 'block' ? ' 복사' : ' 넣기') : ''}
        </div>
      )}
    </section>
  )
}

function focusEditor() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('#region-editor [role="slider"], #region-editor button')?.focus())
}

export function blockMenu(b: Block, zone: Slot): MenuItem[] {
  const stomp = zone === 'pre' || zone === 'post'
  const p = currentPreset(getState())
  return [
    { label: b.on ? '끄기' : '켜기', hint: 'B', run: () => A.toggleBlocks([b.id]) },
    { label: '노브 조절', run: () => focusEditor() },
    { label: '장비 바꾸기…', hint: 'R', run: () => A.openSlot({ kind: 'replace', id: b.id }) },
    { label: '소리 고르기…', disabled: zone === 'cab', run: () => setUi({ popover: 'sound' }) },
    ...(T3K_KEY ? [{ label: 'TONE3000에서 고르기…', disabled: getState().ui.offline, run: () => void import('../app/t3k').then((m) => m.pickFromT3k(b.id)) }] : []),
    '-',
    { label: '앞으로 이동', hint: 'Alt+←', disabled: !stomp || p.pre[0]?.id === b.id, run: () => stepPedal(b, -1) },
    { label: '뒤로 이동', hint: 'Alt+→', disabled: !stomp || p.post.at(-1)?.id === b.id, run: () => stepPedal(b, 1) },
    { label: '잘라내기', hint: `${isMac ? '⌘' : 'Ctrl+'}X`, disabled: !stomp, run: () => A.copyBlocks(undefined, true) },
    { label: '복사', hint: `${isMac ? '⌘' : 'Ctrl+'}C`, run: () => A.copyBlocks() },
    { label: '붙여넣기', hint: `${isMac ? '⌘' : 'Ctrl+'}V`, disabled: !A.hasClip(), run: () => A.pasteBlocks() },
    { label: '설정만 붙여넣기', hint: `${isMac ? '⇧⌘' : 'Ctrl+Shift+'}V`, disabled: !A.hasClip(), run: () => A.pasteBlocks(undefined, true) },
    { label: '복제', hint: `${isMac ? '⌘' : 'Ctrl+'}D`, disabled: !stomp, run: () => A.duplicate() },
    '-',
    { label: '발 스위치에 연결', disabled: !stomp, sub: ['A', 'B', 'C', 'D', 'E', 'F'].map((l, i) => ({ label: l, checked: Boolean(p.stomps[i]?.includes(b.id)), run: () => A.linkFoot(i, [b.id]) })) },
    { label: '처음 값으로', run: () => A.resetBlock(b.id) },
    '-',
    { label: '빼기', hint: isMac ? '⌫' : 'Delete', disabled: !stomp, run: () => A.removeSelected() },
  ]
}
