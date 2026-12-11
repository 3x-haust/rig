import { memo, useRef } from 'react'
import * as A from '../app/actions'
import { currentPreset, getState, selection, setUi, useApp } from '../app/store'
import { captionName, gearInfo, gearTitle, soundLabel } from '../gear/model'
import { retrySound } from '../engine/resolve'
import { MAX_POST, MAX_PRE, type Block, type Preset, type Zone } from '../model/types'
import { kindOf } from '../gear/catalog'
import { isMac } from '../platform'
import { PhotoGear } from './PhotoGear'
import { menuFromEvent, type MenuItem } from './ContextMenu'
import { beginDrag, useDrag, type Target } from './drag'
import { Icon } from './Icon'

const PAD = 16
const GAP = 16
const IO = 40
const LABEL = 28
const CAPTION = 30
const MIN_W = 44
const EMPTY_W = 132

interface Item {
  kind: 'block' | 'empty'
  block?: Block
  zone: 'pre' | 'amp' | 'cab' | 'post'
  w: number
  h: number
}

export interface Row {
  items: Item[]
  start: 'in' | 'wrap'
  end: 'out' | 'wrap'
}

function sizeOf(b: Block, zone: Item['zone']): { w: number; h: number } {
  const g = gearInfo(b.gear)
  const w = g?.widthIn ?? 2.9
  const h = g?.heightIn ?? 4.9
  if (zone === 'amp') return { w: (w * 4.2) / h, h: 4.2 }
  if (zone === 'cab') return { w: (w * 5.4) / h, h: 5.4 }
  if (h > 6) return { w: (w * 6) / h, h: 6 }
  return { w, h }
}

function fit(items: Item[], availW: number, availH: number) {
  const maxH = Math.max(...items.map((i) => (i.kind === 'empty' ? 0 : i.h)), 1)
  let ppi = Math.min(availH / maxH, 90)
  const fixed = new Set<Item>()
  for (let k = 0; k < 3; k++) {
    let room = availW
    let inches = 0
    for (const it of items) {
      if (it.kind === 'empty') room -= EMPTY_W
      else if (fixed.has(it)) room -= MIN_W
      else inches += it.w
    }
    const byW = inches > 0 ? room / inches : 90
    ppi = Math.max(4, Math.min(byW, availH / maxH, 90))
    let more = false
    for (const it of items) if (it.kind === 'block' && !fixed.has(it) && it.w * ppi < MIN_W) {
      fixed.add(it)
      more = true
    }
    if (!more) break
  }
  return ppi
}

export function stageLayout(p: Preset, W: number, H: number) {
  const pre: Item[] = p.pre.length ? p.pre.map((b) => ({ kind: 'block', block: b, zone: 'pre', ...sizeOf(b, 'pre') })) : [{ kind: 'empty', zone: 'pre', w: 0, h: 0 }]
  const core: Item[] = [
    { kind: 'block', block: p.amp, zone: 'amp', ...sizeOf(p.amp, 'amp') },
    { kind: 'block', block: p.cab, zone: 'cab', ...sizeOf(p.cab, 'cab') },
    ...p.post.map((b): Item => ({ kind: 'block', block: b, zone: 'post', ...sizeOf(b, 'post') })),
  ]
  const all = [...pre, ...core]
  const rowW = (n: number) => W - PAD * 2 - IO * 2 - GAP * (n + 1)
  const one = fit(all, rowW(all.length), H - LABEL - CAPTION - 28)
  if (p.pre.length >= 2) {
    const half = (H - 28) / 2 - LABEL - CAPTION
    const two = Math.min(fit(pre, rowW(pre.length), half), fit(core, rowW(core.length), half))
    if (two > one * 1.04) return { ppi: two, rows: [{ items: pre, start: 'in', end: 'wrap' }, { items: core, start: 'wrap', end: 'out' }] as Row[] }
  }
  return { ppi: one, rows: [{ items: all, start: 'in', end: 'out' }] as Row[] }
}

const ZONE_LABEL: Record<Item['zone'], string> = { pre: '앰프 앞', amp: '앰프 · 캐비닛', cab: '', post: '앰프 뒤' }

export function Stage({ width, height }: { width: number; height: number }) {
  const p = useApp((s) => currentPreset(s))
  const sel = useApp((s) => selection(s))
  const audition = useApp((s) => s.ui.audition)
  const linking = useApp((s) => s.ui.linking)
  const status = useApp((s) => s.engine.loading)
  const drag = useDrag()
  const { ppi, rows } = stageLayout(p, width, height - 36)
  const preFull = p.pre.length >= MAX_PRE
  const postFull = p.post.length >= MAX_POST
  const listRef = useRef<HTMLDivElement>(null)

  const target = drag?.target
  const gapActive = (zone: Zone, at: number) => target?.kind === 'gap' && target.zone === zone && target.at === at

  const renderGap = (zone: Zone | null, at: number, key: string, h: number) => {
    const full = zone === 'pre' ? preFull : zone === 'post' ? postFull : true
    if (!zone)
      return (
        <div key={key} className="gap fixed" style={{ height: h }}>
          <span className="cable" />
        </div>
      )
    return (
      <div
        key={key}
        className={`gap${gapActive(zone, at) ? ' drop' : ''}${full ? ' full' : ''}`}
        style={{ height: h }}
        data-gap={`${zone}:${at}`}
        data-drop={`gap:${zone}:${at}`}
        data-full={full}
        onContextMenu={(e) =>
          menuFromEvent(e, [
            { label: '여기에 넣기…', disabled: full, run: () => A.openSlot({ kind: 'insert', zone, at }) },
            { label: '붙여넣기', disabled: !A.hasClip() || full, run: () => A.pasteAt(zone, at) },
          ])
        }
      >
        <span className="cable" />
        <button
          className="gap-add"
          aria-label={`${zone === 'pre' ? '앰프 앞' : '앰프 뒤'} ${at + 1}번째에 넣기`}
          data-tip={full ? (zone === 'pre' ? '앰프 앞은 12개까지' : '앰프 뒤는 8개까지') : '여기에 넣기'}
          data-key={full ? undefined : 'I'}
          disabled={full}
          tabIndex={-1}
          onClick={() => A.openSlot({ kind: 'insert', zone, at })}
        >
          <Icon name="plus" size={12} />
        </button>
      </div>
    )
  }

  return (
    <div
      id="region-stage"
      className={`stage${linking !== null ? ' linking' : ''}`}
      onContextMenu={(e) =>
        menuFromEvent(e, [
          { label: '붙여넣기', disabled: !A.hasClip(), run: () => A.pasteBlocks() },
          { label: '페달 넣기…', disabled: preFull, run: () => A.openSlot({ kind: 'insert', zone: 'pre', at: p.pre.length }) },
          { label: '모두 고르기', run: () => A.selectAll() },
        ])
      }
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && getState().ui.audition) A.cancelAudition()
      }}
    >
      <div className="board-head"><h2>페달보드</h2>
        <button className="btn" disabled={preFull && postFull} onClick={() => A.openSlot({kind: 'insert', zone: preFull ? 'post' : 'pre', at: preFull ? p.post.length : p.pre.length})}><Icon name="plus" size={13}/> 페달 추가</button>
      </div>
      {linking !== null && (
        <div className="link-hint" role="status">
          연결할 블록을 누르세요 · esc 취소
        </div>
      )}
      <div ref={listRef} id="stage-list" className="stage-list" role="listbox" aria-label="체인" aria-multiselectable="true" style={{ gap: rows.length > 1 ? 28 : 0 }}>
        {rows.map((row, ri) => {
          const areaH = Math.max(...row.items.map((i) => (i.kind === 'block' ? i.h * ppi : 0)), 60)
          const jack = Math.max(12, Math.min(...row.items.filter((i) => i.kind === 'block').map((i) => i.h * ppi), areaH) * 0.42)
          let lastZone: Item['zone'] | null = null
          const parts: React.ReactNode[] = []
          parts.push(
            <div key="start" className="io" style={{ height: areaH }}>
              <span className="io-tag disp" style={{ bottom: jack - 12 }}>
                {row.start === 'in' ? 'IN' : '↘'}
              </span>
            </div>,
          )
          row.items.forEach((it, i) => {
            const prev = row.items[i - 1]
            const gapZone: Zone | null = it.zone === 'pre' ? 'pre' : it.zone === 'post' ? 'post' : it.zone === 'amp' ? 'pre' : it.zone === 'cab' ? null : 'post'
            let at = 0
            if (it.zone === 'pre') at = it.kind === 'empty' ? 0 : p.pre.indexOf(it.block!)
            else if (it.zone === 'amp') at = p.pre.length
            else if (it.zone === 'post') at = p.post.indexOf(it.block!)
            const gz: Zone | null = it.zone === 'cab' ? null : gapZone
            const showGap = !(it.zone === 'amp' && row.start === 'wrap' && false)
            if (showGap && !(prev?.kind === 'empty' && it.zone === 'amp')) parts.push(renderGap(it.kind === 'empty' ? null : gz, at, `g${i}`, areaH))
            else parts.push(renderGap(null, 0, `g${i}`, areaH))
            const label = it.zone !== lastZone && ZONE_LABEL[it.zone] ? ZONE_LABEL[it.zone] : null
            lastZone = it.zone === 'cab' ? 'amp' : it.zone
            if (it.kind === 'empty')
              parts.push(
                <div key="empty" className="col" style={{ width: EMPTY_W }}>
                  <div className="zone-label">{label}</div>
                  <div className="area" style={{ height: areaH }}>
                    <button className="empty-slot" data-drop="gap:pre:0" data-gap="pre:0" style={{ height: Math.min(areaH, 2.9 * ppi * 1.4) }} onClick={() => A.openSlot({ kind: 'insert', zone: 'pre', at: 0 })}>
                      <span>+ 페달 넣기</span>
                      <span className="faint">또는 장비를 끌어 놓기</span>
                    </button>
                  </div>
                  <div className="caption" />
                </div>,
              )
            else
              parts.push(
                <StageBlock
                  key={it.block!.id}
                  block={it.block!}
                  zone={it.zone}
                  ppi={ppi}
                  areaH={areaH}
                  label={label}
                  selected={sel.includes(it.block!.id)}
                  primary={sel[0] === it.block!.id}
                  auditioning={audition?.temp === it.block!.id}
                  loading={status[it.block!.id]}
                  dropReplace={target?.kind === 'block' && target.id === it.block!.id}
                  dragged={drag?.payload.kind === 'block' && drag.payload.id === it.block!.id}
                  linking={linking}
                />,
              )
          })
          const last = row.items[row.items.length - 1]
          const endZone: Zone | null = last.zone === 'pre' ? 'pre' : last.zone === 'post' || last.zone === 'cab' ? 'post' : null
          const endAt = endZone === 'pre' ? (last.kind === 'empty' ? 0 : p.pre.length) : endZone === 'post' ? p.post.length : 0
          parts.push(renderGap(last.kind === 'empty' ? null : endZone, endAt, 'gend', areaH))
          parts.push(
            <div key="end" className="io" style={{ height: areaH }}>
              <span className="io-tag disp" style={{ bottom: jack - 12 }}>
                {row.end === 'out' ? 'OUT' : '↘'}
              </span>
            </div>,
          )
          return (
            <div key={ri} className="stage-row" style={{ '--jack': `${jack}px` } as React.CSSProperties}>
              {parts}
            </div>
          )
        })}
      </div>
      <DragGhost />
    </div>
  )
}

function DragGhost() {
  const d = useDrag()
  if (!d || d.payload.kind === 'preset') return null
  const remove = d.target?.kind === 'remove'
  return (
    <div className={`drag-ghost${remove ? ' remove' : ''}`} style={{ left: d.x + 12, top: d.y + 12 }}>
      {d.payload.label}
      {remove ? ' · 놓으면 빼요' : d.copy ? ' · 복사' : d.target?.kind === 'block' ? ' · 바꾸기' : ''}
    </div>
  )
}

interface BlockProps {
  block: Block
  zone: Item['zone']
  ppi: number
  areaH: number
  label: string | null
  selected: boolean
  primary: boolean
  auditioning: boolean
  loading?: 'loading' | 'error'
  dropReplace: boolean
  dragged: boolean
  linking: number | null
}

export function blockMenu(b: Block, zone: Item['zone']): MenuItem[] {
  const stomp = zone === 'pre' || zone === 'post'
  const p = currentPreset(getState())
  return [
    { label: b.on ? '끄기' : '켜기', hint: 'B', run: () => A.toggleBlocks([b.id]) },
    { label: '편집', run: () => focusEditor() },
    { label: '장비 바꾸기…', hint: 'R', run: () => A.openSlot({ kind: 'replace', id: b.id }) },
    { label: '소리 고르기…', disabled: zone === 'cab', run: () => setUi({ popover: 'sound' }) },
    { label: 'TONE3000에서 고르기…', disabled: getState().ui.offline, run: () => void import('../app/t3k').then((m) => m.pickFromT3k(b.id)) },
    '-',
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

export function focusEditor() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('#region-editor [role="slider"], #region-editor button')?.focus())
}

const StageBlock = memo(function StageBlock({ block, zone, ppi, areaH, label, selected, primary, auditioning, loading, dropReplace, dragged, linking }: BlockProps) {
  const t = gearTitle(block)
  const g = gearInfo(block.gear)
  const color = g?.color ?? t.color
  const stomp = zone === 'pre' || zone === 'post'
  const name = captionName(block)
  const err = useApp((s) => s.engine.errors[block.id])
  const cabOff = zone === 'cab' && !block.on
  const sel = selected && !auditioning

  const onDrop = (tg: Target, copy: boolean) => {
    if (!tg) return
    if (tg.kind === 'remove') return A.removeSelected([block.id])
    if (tg.kind === 'gap') A.moveTo(block.id, tg.zone, tg.at, copy)
  }

  const click = (e: React.PointerEvent | React.MouseEvent) => {
    const s = getState()
    if (s.ui.linking !== null) {
      if (!stomp) return
      const cur = currentPreset(s).stomps[s.ui.linking] ?? []
      const add = e.shiftKey || (isMac ? e.metaKey : e.ctrlKey)
      A.linkFoot(s.ui.linking, add ? (cur.includes(block.id) ? cur.filter((x) => x !== block.id) : [...cur, block.id]) : [block.id])
      return
    }
    if (s.ui.audition && !auditioning) A.cancelAudition()
    A.select(block.id, e.shiftKey ? 'range' : (isMac ? e.metaKey : e.ctrlKey) ? 'add' : 'set')
  }

  return (
    <div className={`col${dragged ? ' dragged' : ''}`} style={{ width: Math.max(44, (g?.widthIn ?? 2.9) * (zone === 'amp' ? 4.2 / (g?.heightIn ?? 4.2) : zone === 'cab' ? 5.4 / (g?.heightIn ?? 5.4) : (g?.heightIn ?? 4.9) > 6 ? 6 / (g?.heightIn ?? 6) : 1) * ppi) }}>
      <div className="zone-label">{label}</div>
      <div className="area" style={{ height: areaH }}>
        <div
          className={`blk${sel ? ' sel' : ''}${primary ? ' primary' : ''}${block.on ? '' : ' off'}${auditioning ? ' audition' : ''}${loading === 'loading' ? ' loading' : ''}${dropReplace ? ' replace' : ''}`}
          role="option"
          aria-selected={selected}
          aria-label={`${t.brand} ${t.name}, ${block.on ? '켜짐' : '꺼짐'}`}
          tabIndex={primary ? 0 : -1}
          data-block={block.id}
          data-slot={zone}
          data-drop={`block:${block.id}`}
          data-tip={`${t.brand} ${t.name} · ${soundLabel(block)}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            if (!stomp) return
            if (getState().ui.linking !== null) return
            beginDrag(e, { kind: 'block', id: block.id, label: name, gear: block.gear }, onDrop)
          }}
          onClick={click}
          onDoubleClick={() => A.toggleBlocks([block.id])}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              focusEditor()
            }
          }}
          onContextMenu={(e) => {
            if (!selected) A.select(block.id)
            menuFromEvent(e, blockMenu(block, zone))
          }}
        >
          <PhotoGear block={block} ppi={zone === 'amp' ? (ppi * 4.2) / (g?.heightIn ?? 4.2) : zone === 'cab' ? (ppi * 5.4) / (g?.heightIn ?? 5.4) : (g?.heightIn ?? 0) > 6 ? (ppi * 6) / g!.heightIn : ppi} onParam={(id, v, grp) => A.setParam(block.id, id, v, grp)} onToggle={() => A.toggleBlocks([block.id])} />
          {auditioning && <span className="audition-tag">들어 보는 중</span>}
          {dropReplace && <span className="replace-tag">바꾸기</span>}
          {stomp && (
            <button
              className="blk-x"
              aria-label={`${name} 빼기`}
              tabIndex={-1}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                A.removeSelected([block.id])
              }}
            >
              <Icon name="close" size={12} />
            </button>
          )}
          {linking !== null && stomp && <span className="link-flash" />}
        </div>
      </div>
      <div className={`caption${sel ? ' sel' : ''}${err ? ' err' : ''}`}>
        <button
          className={`led small${block.on ? ' on' : ''}`}
          style={{ '--led': color } as React.CSSProperties}
          aria-label={`${name} ${block.on ? '끄기' : '켜기'}`}
          tabIndex={-1}
          onClick={() => A.toggleBlocks([block.id])}
        />
        {err || loading === 'error' ? (
          <button className="cap-err" onClick={() => retrySound(`b:${block.id}`)} onContextMenu={(e) => menuFromEvent(e, [{ label: '소리 고르기…', run: () => (A.select(block.id), setUi({ popover: 'sound' })) }])}>
            못 불러옴 · 다시
          </button>
        ) : (
          <span className="cap-name">{cabOff && kindOf(block.gear) === 'cab' ? `${name} · 꺼 둠` : name}</span>
        )}
        {loading === 'loading' && <span className="cap-progress" />}
      </div>
    </div>
  )
})
