import { useMemo, useRef, useState } from 'react'
import * as A from '../app/actions'
import { displayName, getState, isEdited, isEmptySlot, presetAt, setUi, useApp } from '../app/store'
import { BANK, factoryKey, isStock, isFactory, keyIndex, presetNo } from '../model/types'
import { factorySync } from '../model/factory'
import { initials } from '../gear/search'
import { isMac } from '../platform'
import { menuFromEvent } from './ContextMenu'
import { beginDrag, useDrag } from './drag'
import { Icon } from './Icon'
import { GearBrowser } from './GearBrowser'
import type { Layout } from './App'

export function Sidebar({ layout }: { layout: Layout }) {
  const tab = useApp((s) => s.ui.sideTab)
  return (
    <aside id="region-side" className={`sidebar${layout.sideDocked ? '' : ' floating'}`} style={{ width: layout.side }} aria-label="라이브러리">
      <div className="side-heading">
        <div className="side-tabs seg wide" role="tablist">
          <button role="tab" aria-selected={tab === 'presets'} onClick={A.showPresets} data-tip="프리셋" data-key={isMac ? '⌘1' : 'Ctrl+1'}>
            프리셋
          </button>
          <button role="tab" aria-selected={tab === 'gear'} onClick={() => setUi({ sideTab: 'gear' })} data-tip="장비" data-key={isMac ? '⌘2' : 'Ctrl+2'}>
            장비
          </button>
        </div>
        <button className="btn icon ghost" aria-label="목록 닫기" data-tip="목록 닫기" data-key="Esc" onClick={A.closeSidebar}><Icon name="close" /></button>
      </div>
      {tab === 'presets' ? <PresetBrowser /> : <GearBrowser docked={layout.sideDocked} />}
      <div
        className="side-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="사이드바 폭"
        onPointerDown={(e) => {
          e.preventDefault()
          const x0 = e.clientX
          const w0 = layout.side
          const move = (ev: PointerEvent) => setUi({ sideWidth: Math.max(320, Math.min(420, Math.round(w0 + ev.clientX - x0))) })
          const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            document.body.classList.remove('resizing-h')
          }
          document.body.classList.add('resizing-h')
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }}
      />
    </aside>
  )
}

type Row = { type: 'head'; text: string } | { type: 'preset'; key: string }

export function PresetBrowser() {
  const s = useApp((x) => x)
  const filter = s.ui.presetFilter
  const q = s.ui.presetSearch.trim().toLowerCase()
  const listRef = useRef<HTMLDivElement>(null)
  const drag = useDrag()
  const [renaming, setRenaming] = useState<string | null>(null)

  const rows = useMemo(() => {
    const out: Row[] = []
    const match = (k: string) => {
      if (!q) return true
      const p = presetAt(s, k)
      const name = displayName(p).toLowerCase()
      return name.includes(q) || presetNo(k).toLowerCase().includes(q) || initials(name).replace(/\s/g, '').includes(q)
    }
    const fav = filter === 'fav'
    if (filter !== 'mine') {
      for (const inst of ['guitar', 'bass'] as const) {
        const keys = factorySync().map((p, i) => p.instrument === inst ? factoryKey(i) : '')
          .filter(k => k && (!fav || s.favPresets.includes(k)) && match(k))
        if (!keys.length) continue
        out.push({ type: 'head', text: inst === 'bass' ? '베이스' : '일렉기타' })
        keys.forEach(key => out.push({ type: 'preset', key }))
      }
    }
    if (filter !== 'factory') {
      const older = [...new Set([...Object.keys(s.edits), ...s.favPresets])]
        .filter(k => isFactory(k) && !isStock(k) && (!fav || s.favPresets.includes(k)) && match(k))
      if (older.length) {
        out.push({ type: 'head', text: '이전 버전' })
        older.forEach(key => out.push({ type: 'preset', key }))
      }
      let last = -1
      s.user.forEach((p, i) => (p || `u:${i}` in s.edits) && (last = i))
      const banks = Math.min(600 / BANK, Math.floor(last / BANK) + 2)
      for (let b = 0; b < banks; b++) {
        const keys = Array.from({ length: BANK }, (_, j) => `u:${b * BANK + j}`).filter((k) => (fav ? s.favPresets.includes(k) : true) && (q ? !isEmptySlot(s, k) && match(k) : true))
        if (!keys.length) continue
        out.push({ type: 'head', text: `뱅크 ${String(b + 1).padStart(2, '0')}` })
        keys.forEach((k) => out.push({ type: 'preset', key: k }))
      }
    }
    return out
  }, [s.user, s.edits, s.favPresets, filter, q, s.instrument])

  const keys = rows.filter((r): r is { type: 'preset'; key: string } => r.type === 'preset').map((r) => r.key)

  const menu = (k: string) => (e: React.MouseEvent) =>
    menuFromEvent(e, [
      { label: '불러오기', disabled: isEmptySlot(s, k), run: () => void A.loadPreset(k) },
      { label: '이름 바꾸기', disabled: isEmptySlot(s, k) || isFactory(k), run: () => void A.loadPreset(k).then(() => setRenaming(k)) },
      { label: '복제', disabled: isEmptySlot(s, k), run: () => A.duplicatePreset(k) },
      { label: '즐겨찾기', checked: s.favPresets.includes(k), run: () => A.toggleFavPreset(k) },
      { label: '내보내기…', disabled: isEmptySlot(s, k), run: () => void A.loadPreset(k).then(() => import('../app/files').then((m) => m.exportPresetDialog())) },
      { label: '저장한 상태로 되돌리기', disabled: !isEdited(s, k), run: () => A.revertPreset(k) },
      '-',
      { label: '지우기', disabled: isFactory(k) || isEmptySlot(s, k), danger: true, run: () => A.deletePreset(k) },
    ])

  return (
    <div className="pb">
      <div className="side-pad">
        <label className="search">
          <Icon name="search" />
          <input
            className="field"
            type="search" aria-label="프리셋 찾기" placeholder="프리셋 이름 또는 번호"
            value={s.ui.presetSearch}
            onChange={(e) => setUi({ presetSearch: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                listRef.current?.querySelector<HTMLElement>('.pb-row')?.focus()
              }
              if (e.key === 'Escape' && s.ui.presetSearch) {
                e.stopPropagation()
                setUi({ presetSearch: '' })
              }
            }}
          />
        </label>
        <div className="seg" role="radiogroup" aria-label="프리셋 고르기">
          {(
            [
              ['factory', '기본'],
              ['mine', '내 것'],
              ['all', '전부'],
              ['fav', '★'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} role="radio" aria-checked={filter === v} aria-label={v === 'fav' ? '즐겨찾기' : undefined} onClick={() => setUi({ presetFilter: v })}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div ref={listRef} className="pb-list" role="listbox" aria-label="프리셋">
        {rows.map((r, i) =>
          r.type === 'head' ? (
            <div key={`h${i}`} className="pb-head" role="presentation">
              {r.text}
            </div>
          ) : (
            <PresetRow
              key={r.key}
              k={r.key}
              cur={s.cur === r.key}
              empty={isEmptySlot(s, r.key)}
              edited={isEdited(s, r.key)}
              fav={s.favPresets.includes(r.key)}
              name={isStock(r.key) ? presetAt(s,r.key).name : displayName(presetAt(s, r.key))}
              bpm={isStock(r.key) ? presetAt(s,r.key).tempo : undefined}
              renaming={renaming === r.key}
              onRenamed={(name) => {
                setRenaming(null)
                if (name) A.renamePreset(r.key, name)
              }}
              dropHere={drag?.target?.kind === 'preset' && drag.target.key === r.key && drag.payload.kind === 'preset'}
              onMenu={menu(r.key)}
              onKey={(e) => {
                const at = keys.indexOf(r.key)
                const go = (k?: string) => k && listRef.current?.querySelector<HTMLElement>(`[data-preset="${k}"]`)?.focus()
                if (e.key === 'ArrowDown') go(keys[at + 1])
                else if (e.key === 'ArrowUp') go(keys[at - 1])
                else if (e.key === 'Enter') {
                  if (!isEmptySlot(getState(), r.key)) void A.loadPreset(r.key)
                }
                else return
                e.preventDefault()
                e.stopPropagation()
              }}
            />
          ),
        )}
        {!rows.length && <div className="side-empty"><p>{q ? `‘${s.ui.presetSearch}’ 검색 결과가 없어요.` : '이 필터에 맞는 프리셋이 없어요.'}</p>
          <button className="btn small" onClick={() => setUi({ presetSearch: '', presetFilter: 'all' })}>모든 프리셋 보기</button></div>}
      </div>
      <div className="side-foot">
        <button className="btn small" onClick={() => A.newPreset()}>
          새 프리셋
        </button>
        <button className="btn small" onClick={() => void import('../app/files').then((m) => m.importPresetDialog())}>
          가져오기
        </button>
      </div>
    </div>
  )
}

function PresetRow(props: { bpm?: number; k: string; cur: boolean; empty: boolean; edited: boolean; fav: boolean; name: string; renaming: boolean; onRenamed: (n: string | null) => void; dropHere: boolean; onMenu: (e: React.MouseEvent) => void; onKey: (e: React.KeyboardEvent) => void }) {
  const { k, cur, empty, edited, fav, name } = props
  return (
    <div
      role="option"
      aria-selected={cur}
      tabIndex={cur ? 0 : -1}
      data-preset={k}
      className={`pb-row${props.bpm ? ' stock' : ''}${cur ? ' cur' : ''}${empty ? ' empty' : ''}${props.dropHere ? ' drop' : ''}`}
      onPointerDown={(e) => {
        if (isFactory(k) || empty || props.renaming) return
        beginDrag(
          e,
          { kind: 'preset', key: k, label: name },
          (t) => {
            if (t?.kind === 'preset' && !isFactory(t.key) && t.key !== k) A.movePreset(k, keyIndex(t.key))
          },
          () => void A.loadPreset(k),
        )
      }}
      onClick={(e) => {
        if (isFactory(k) && !empty) void A.loadPreset(k)
        else if (empty) void A.loadPreset(k)
        e.currentTarget.focus()
      }}
      onKeyDown={props.onKey}
      onContextMenu={props.onMenu}
    >
      <span className={`num pb-no${edited ? ' edited' : ''}`}>{presetNo(k)}</span>
      {props.renaming ? (
        <input
          autoFocus
          className="field pb-rename"
          defaultValue={name}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') props.onRenamed((e.target as HTMLInputElement).value.trim())
            if (e.key === 'Escape') props.onRenamed(null)
          }}
          onBlur={(e) => props.onRenamed(e.target.value.trim())}
        />
      ) : (
        <span className="pb-name">{empty ? '빈 칸' : name}</span>
      )}
      {props.bpm && <span className="pb-tempo num">{props.bpm} BPM</span>}
      {edited && <span className="edited-dot" aria-label="편집됨" />}
      {fav && !edited && <Icon name="star" size={12} fill className="pb-star" />}
    </div>
  )
}
