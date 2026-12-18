import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as A from '../app/actions'
import { presetRows } from '../app/presets'
import { getState, isEdited, presetAt, setUi, useApp } from '../app/store'
import { isFactory, keyIndex } from '../model/types'
import { isMac } from '../platform'
import { menuFromEvent, openMenu, type MenuItem } from './ContextMenu'
import { beginDrag, usePresetDrop } from './drag'
import { Icon } from './Icon'
import { GearBrowser } from './GearBrowser'
import { PresetName } from './PresetName'
import type { Layout } from './App'
import '../styles/library.css'

export function Sidebar({ layout }: { layout: Layout }) {
  const tab = useApp(s => s.ui.sideTab)
  const resize = useRef<{ x: number; w: number } | null>(null)
  const size = (width: number) => setUi({ sideWidth: Math.max(232, Math.min(420, layout.W - 720, width)) })
  return (
    <aside id="region-side" className="sidebar" aria-label="라이브러리">
      <div className="library-tabs" role="group" aria-label="목록">
        <button aria-pressed={tab === 'presets'} onClick={A.showPresets} data-tip="프리셋" data-key={isMac ? '⌘1' : 'Ctrl+1'}>
          프리셋
        </button>
        <button className="gear-toggle" aria-pressed={tab === 'gear'} onClick={() => A.focusSearch('gear')}
          data-tip="장비를 누르거나 보드로 끌어 놓기" data-key={isMac ? '⌘2' : 'Ctrl+2'}>
          <Icon name="plus" size={14} /> 장비 추가
        </button>
      </div>
      {tab === 'presets' ? <PresetBrowser /> : <GearBrowser />}
      <div className="side-resize" role="separator" aria-orientation="vertical" aria-label="목록 폭"
        tabIndex={0} aria-valuemin={232} aria-valuemax={Math.min(420, layout.W - 720)} aria-valuenow={layout.side}
        onKeyDown={e => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          size(layout.side + (e.key === 'ArrowLeft' ? -12 : 12))
        }}
        onDoubleClick={() => size(276)}
        onPointerDown={e => {
          if (e.button !== 0 || !e.isPrimary) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          resize.current = { x: e.clientX, w: layout.side }
        }}
        onPointerMove={e => {
          const start = resize.current
          if (start && e.currentTarget.hasPointerCapture(e.pointerId)) size(start.w + e.clientX - start.x)
        }}
        onLostPointerCapture={() => { resize.current = null }} />
    </aside>
  )
}

const shortcut = isMac ? '⌘F' : 'Ctrl+F'

export function PresetBrowser({ popup = false }: { popup?: boolean }) {
  const s = useApp(({ user, edits, cur, instrument, favPresets, ui }) => ({ user, edits, cur, instrument, favPresets, ui }))
  const { presetFilter: filter, presetSearch: query } = s.ui
  const list = useRef<HTMLDivElement>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const drop = usePresetDrop()
  const favorites = useMemo(() => new Set(s.favPresets), [s.favPresets])
  const rows = useMemo(() => presetRows(s), [s])
  const active = rows.some(r => r.key === s.cur) ? s.cur : rows[0]?.key
  const mine = s.user.some((p, i) => (s.edits['u:' + i] ?? p)?.instrument === s.instrument)
  const showKeys = !popup && !s.ui.floor

  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const selected = el.querySelector<HTMLElement>('[aria-selected="true"]')
    if (selected) selected.scrollIntoView({ block: 'nearest' })
    else el.scrollTop = 0
  }, [s.cur, filter, query, s.instrument])

  const pick = (i: number, column = 0) => {
    const row = rows[i]
    if (!row || !list.current) return false
    const button = list.current.querySelectorAll<HTMLElement>('[data-preset]')[i]?.querySelectorAll('button')[column]
    if (!button) return false
    button.focus({ preventScroll: true })
    button.scrollIntoView({ block: 'nearest' })
    if (column === 0) void A.loadPreset(row.key, true)
    return true
  }
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return
    const button = e.target
    if (!(button instanceof HTMLButtonElement)) return
    const row = button.closest<HTMLElement>('[data-preset]')
    const key = row?.dataset.preset
    if (!row || !key) return
    const i = rows.findIndex(r => r.key === key)
    const col = Array.from(row.querySelectorAll('button')).indexOf(button)
    switch (e.key) {
      case 'ArrowUp': if (!pick(i - 1, col)) return; break
      case 'ArrowDown': if (!pick(i + 1, col)) return; break
      case 'ArrowLeft': if (!pick(i, col - 1)) return; break
      case 'ArrowRight': if (!pick(i, col + 1)) return; break
      case 'Home': if (!pick(0, col)) return; break
      case 'End': if (!pick(rows.length - 1, col)) return; break
      case 'F2': if (!isFactory(key)) setRenaming(key); break
      default: return
    }
    e.preventDefault()
  }

  return (
    <div className="pb">
      <div className="library-search">
        <label className="search">
          <Icon name="search" />
          <input id={popup ? 'preset-popup-search' : 'preset-search'} className="field" type="search"
            aria-label="프리셋 찾기" placeholder="프리셋 찾기" data-tip="이름 · 소리 · 초성" data-key={shortcut}
            value={query} onChange={e => setUi({ presetSearch: e.target.value })}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
                if (pick(e.key === 'ArrowUp' ? rows.length - 1 : 0)) e.preventDefault()
              }
              if (e.key === 'Escape' && (query || !popup)) {
                e.stopPropagation()
                e.preventDefault()
                if (query) setUi({ presetSearch: '' })
                else e.currentTarget.blur()
              }
            }} />
        </label>
        {(mine || filter === 'mine') && <button className="btn icon ghost" aria-label="내 프리셋만 보기" data-tip="내 프리셋만 보기"
          aria-pressed={filter === 'mine'} onClick={() => setUi({ presetFilter: filter === 'mine' ? 'all' : 'mine' })}>
          <Icon name="folder" />
        </button>}
        <button className="btn icon ghost" aria-label="즐겨찾기만 보기" data-tip="즐겨찾기만 보기"
          aria-pressed={filter === 'fav'} onClick={() => setUi({ presetFilter: filter === 'fav' ? 'all' : 'fav' })}>
          <Icon name="star" fill={filter === 'fav'} />
        </button>
      </div>
      {!!rows.length && <div className="preset-list" ref={list} role="grid" aria-label="프리셋" onKeyDown={onKey}>
        {rows.map((r, i) => (
          <ToneRow key={r.key} presetKey={r.key} title={r.title} subtitle={r.subtitle} heading={r.group !== rows[i-1]?.group ? r.group : undefined}
            number={showKeys && i < 6 ? i + 1 : undefined} active={r.key === active} current={s.cur === r.key}
            edited={isEdited(s, r.key)} favorite={favorites.has(r.key)} renaming={renaming === r.key}
            setRenaming={setRenaming}
            dropHere={drop === r.key && !isFactory(r.key)}
          />
        ))}
      </div>}
      {!rows.length && <div className="side-empty">
        <p>{query ? '일치하는 프리셋이 없어요.' : filter === 'fav' ? '자주 쓰는 프리셋에 별을 눌러 보세요.' : '저장한 프리셋이 없어요.'}</p>
        <button className="btn small" onClick={() => setUi({ presetFilter: 'all', presetSearch: '' })}>전체 보기</button>
      </div>}
      <div className="side-foot">
        <button className="btn ghost" onClick={A.newPreset}><Icon name="plus" size={14} />새 프리셋</button>
        <button className="btn ghost" onClick={() => void import('../app/files').then(m => m.importPresetDialog())}>가져오기…</button>
      </div>
    </div>
  )
}

interface RowProps {
  presetKey: string
  title: string
  subtitle: string
  heading?: string
  number?: number
  active: boolean
  current: boolean
  edited: boolean
  favorite: boolean
  renaming: boolean
  setRenaming: (key: string | null) => void
  dropHere: boolean
}

// Keep the other rows out of the render path while a knob is moving.
const ToneRow = memo(function ToneRow({
  presetKey: key, title, subtitle, heading, number, active, current, edited, favorite, renaming, setRenaming, dropHere,
}: RowProps) {
  const tap = useRef(false)
  const movable = !isFactory(key)
  const menu = (): MenuItem[] => [
    { label: '이름 바꾸기', disabled: isFactory(key), run: () => setRenaming(key) },
    { label: '내 프리셋에 복제', run: () => A.duplicatePreset(key) },
    { label: '내보내기…', run: () => void import('../app/files').then(m => m.exportPresetDialog(presetAt(getState(), key))) },
    { label: '저장한 상태로 되돌리기', disabled: !edited, run: () => A.revertPreset(key) },
    ...(isFactory(key) ? [] : [
      '-' as const,
      { label: '지우기', danger: true, sub: [{ label: '프리셋 지우기', danger: true, run: () => A.deletePreset(key) }] },
    ]),
  ]
  return (
    <>
      {heading && <div role="presentation" className="preset-heading">{heading}</div>}
      <div role="row" aria-selected={current} data-preset={key} className="preset-item" data-drop-here={dropHere}
        onContextMenu={e => menuFromEvent(e, menu())}>
        <div role="gridcell" className="preset-text">
          {renaming ? <PresetName presetKey={key} name={title} onClose={() => setRenaming(null)} /> : (
            <button className="tone-row" aria-current={current} tabIndex={active ? 0 : -1}
              aria-keyshortcuts={number ? String(number) : undefined}
              onDoubleClick={() => { if (movable) setRenaming(key) }}
              onPointerDown={e => {
                if (!movable) return
                tap.current = false
                beginDrag(e, { kind: 'preset', key, label: title }, target => {
                  if (target?.kind === 'preset' && !isFactory(target.key) && target.key !== key) A.movePreset(key, keyIndex(target.key))
                }, () => { tap.current = true })
              }}
              onClick={e => {
                if (!movable || e.detail === 0 || tap.current) {
                  if (e.detail > 0) e.currentTarget.blur()
                  void A.loadPreset(key)
                }
                tap.current = false
              }}>
              {number && <kbd className="tone-number">{number}</kbd>}
              <span className="tone-info">
                <strong>{title}</strong>
                <small>{subtitle}</small>
              </span>
              {edited && <span className="edited-dot" aria-label="수정됨" />}
            </button>
          )}
        </div>
        <div role="gridcell">
          <button className="tone-star" tabIndex={-1} aria-pressed={favorite}
            aria-label={title + (favorite ? ' 즐겨찾기 해제' : ' 즐겨찾기 추가')}
            data-tip={favorite ? '즐겨찾기 해제' : '즐겨찾기 추가'} onClick={() => A.toggleFavPreset(key)}>
            <Icon name="star" fill={favorite} size={14} />
          </button>
        </div>
        <div role="gridcell">
          <button className="tone-options" tabIndex={-1} aria-label={title + ' 더 보기'} aria-haspopup="menu"
            onClick={e => {
              const r = e.currentTarget.getBoundingClientRect()
              openMenu(r.left, r.bottom, menu())
            }}><Icon name="more" size={16} /></button>
        </div>
      </div>
    </>
  )
})
