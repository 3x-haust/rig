import { useEffect, useMemo, useRef, useState } from 'react'
import * as A from '../app/actions'
import { currentPreset, getState, selection, setUi, useApp, type Slot } from '../app/store'
import { ensureGear, loadRows, type GearRow } from '../gear/catalog'
import { buildIndex, search, type Indexed } from '../gear/search'
import { GROUPS, SUB_BY_ID, VOICING_BY_ID, CAB_TAG_KO, colorOfSub, tagLabel, AMP_COLOR, CAB_COLOR } from '../gear/taxonomy'
import { usePhoto } from '../gear/photo'
import { captionName, gearTitle } from '../gear/model'
import { findBlock, slotOf } from '../model/types'
import { menuFromEvent } from './ContextMenu'
import { beginDrag, type Target } from './drag'
import { Icon } from './Icon'
import { isMac } from '../platform'

const ROW_H = 52

let rowsCache: GearRow[] | null = null
function useRows() {
  const [rows, set] = useState<GearRow[] | null>(rowsCache)
  useEffect(() => {
    if (rows) return
    void loadRows().then((r) => {
      rowsCache = r
      set(r)
    })
  }, [rows])
  return rows
}

function slotKind(slot: Slot | null): 'pedal' | 'amp' | 'cab' | null {
  if (!slot) return null
  if (slot.kind === 'insert') return 'pedal'
  const p = currentPreset(getState())
  const z = slotOf(p, slot.id)
  return z === 'amp' ? 'amp' : z === 'cab' ? 'cab' : 'pedal'
}

function slotText(slot: Slot) {
  const p = getState().ui.audition?.base ?? currentPreset(getState())
  if (slot.kind === 'insert') return `+ 자리: ${slot.zone === 'pre' ? '앰프 앞' : '앰프 뒤'} ${slot.at + 1}번째`
  const b = findBlock(p, slot.id)
  return `바꾸기: ${b ? captionName(b) : ''}`
}

function defaultSub(slot: Slot | null) {
  const k = slotKind(slot)
  if (!slot || !k) return null
  if (k === 'amp') return 'amp'
  if (k === 'cab') return 'cab'
  if (slot.kind === 'insert') return slot.zone === 'pre' ? 'group:drive' : 'group:ambience'
  const b = findBlock(currentPreset(getState()), slot.id)
  const sub = b ? gearTitle(b).sub : null
  return sub ? sub : null
}

function inCategory(r: GearRow, cat: string | null) {
  if (!cat) return true
  if (cat === 'amp' || cat === 'cab') return r.kind === cat
  if (r.kind !== 'pedal') return false
  if (cat.startsWith('group:')) return SUB_BY_ID.get(r.sub)?.group === cat.slice(6)
  return r.sub === cat
}

export function GearBrowser({ docked }: { docked: boolean }) {
  const rows = useRows()
  const ui = useApp((s) => s.ui)
  const inst = useApp((s) => s.instrument)
  const favorites = useApp((s) => s.favorites)
  const recents = useApp((s) => s.recents)
  const slot = ui.slot
  const audition = ui.audition
  const [preview, setPreview] = useState<string | null>(null)
  const [scroll, setScroll] = useState(0)
  const [viewH, setViewH] = useState(400)
  const [filterOpen, setFilterOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const kind = slotKind(slot)

  useEffect(() => {
    if (slot) {
      setUi({ browseSub: defaultSub(slot) })
      searchRef.current?.focus()
    }
  }, [slot])

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 })
  }, [ui.browseSub, ui.search, inst, ui.browseInstrument, ui.chips, ui.brandFilter, ui.sort, slot])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setViewH(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const instrument = ui.browseInstrument === 'auto' ? inst : ui.browseInstrument
  const ix: Indexed[] = useMemo(() => (rows ? buildIndex(rows) : []), [rows])
  const fav = useMemo(() => new Set(favorites), [favorites])
  const base = useMemo(
    () =>
      ix.length
        ? search(ix, {
            text: ui.search,
            instrument,
            sub: null,
            kind,
            favorites: ui.chips.includes('fav') ? fav : null,
            recents: ui.chips.includes('recent') ? recents : null,
            photo: ui.chips.includes('photo'),
            captures: ui.chips.includes('caps'),
            brands: ui.brandFilter,
            sort: ui.sort,
          })
        : [],
    [ix, ui.search, instrument, kind, ui.chips, fav, recents, ui.brandFilter, ui.sort],
  )
  const cat = ui.browseSub
  const results = useMemo(() => base.filter((r) => inCategory(r, cat)), [base, cat])
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of base) {
      const keys = r.kind === 'pedal' ? [r.sub, `group:${SUB_BY_ID.get(r.sub)?.group}`] : [r.kind]
      for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1)
    }
    return m
  }, [base])

  const active = slot ? audition?.gear ?? null : preview
  const activeRow = results.find((r) => r.id === active) ?? rows?.find((r) => r.id === active) ?? null

  const go = async (gear: string, apply = false) => {
    const ticket = ++request.current
    const key = getState().cur
    try {
      await ensureGear([gear])
    } catch {
      if (ticket === request.current) A.toast('장비를 불러오지 못했어요. 다시 선택해 주세요.')
      return
    }
    const s = getState()
    if (!listRef.current?.isConnected || ticket !== request.current || s.cur !== key || s.ui.slot !== slot || !s.ui.sidebar || s.ui.sideTab !== 'gear') return
    if (slot) {
      if (s.ui.audition?.gear !== gear) A.startAudition(slot, gear)
      if (apply) A.confirmAudition()
    } else if (apply) {
      insertAfterSelection(gear)
      if (!docked) A.closeSidebar()
    } else setPreview(gear)
  }

  const commitNow = (gear: string) => go(gear, true)

  const step = (d: number) => {
    const i = results.findIndex((r) => r.id === active)
    const next = results[Math.max(0, Math.min(results.length - 1, i + d))]
    if (!next) return
    void go(next.id)
    const top = results.indexOf(next) * ROW_H
    const el = listRef.current
    if (el && (top < el.scrollTop || top + ROW_H > el.scrollTop + el.clientHeight)) el.scrollTop = top - el.clientHeight / 2
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-gear="${CSS.escape(next.id)}"]`)?.focus())
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || (e.target as Element).closest('button')) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      step(e.key === 'ArrowDown' ? 1 : -1)
    } else if (e.key === 'Enter' && results.length) {
      e.preventDefault()
      e.stopPropagation()
      if (active && results.some((r) => r.id === active)) void commitNow(active)
      else if (slot) void go(results[0].id)
      else void commitNow(results[0].id)
    }
  }

  const first = Math.max(0, Math.floor(scroll / ROW_H) - 10)
  const last = Math.min(results.length, Math.ceil((scroll + viewH) / ROW_H) + 10)
  const nFilters = ui.brandFilter.length + (ui.sort !== 'pick' ? 1 : 0)
  const chips: [string, string][] = [
    ['fav', '★ 즐겨찾기'],
    ['recent', '최근'],
    ['caps', '실제 캡처'],
    ['photo', '사진 노브'],
  ]

  const cats: { id: string | null; label: string; color?: string; group?: boolean }[] = [{ id: null, label: '전체' }]
  if (kind !== 'pedal') {
    if (kind !== 'cab') cats.push({ id: 'amp', label: '앰프', color: AMP_COLOR })
    if (kind !== 'amp') cats.push({ id: 'cab', label: '캐비닛', color: CAB_COLOR })
  }
  if (!kind || kind === 'pedal')
    for (const g of GROUPS) {
      cats.push({ id: `group:${g.id}`, label: g.ko, group: true })
      for (const sub of g.subs) cats.push({ id: sub, label: SUB_BY_ID.get(sub)?.ko ?? sub, color: colorOfSub(sub) })
    }

  return (
    <div className="gb" onKeyDown={onKey}>
      {slot && (
        <div className="slot-band">
          <span>{slotText(slot)}</span>
          <button
            className="btn small ghost icon"
            aria-label="자리 풀기"
            onClick={A.clearSlot}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      {ui.offline && <div className="offline-band">오프라인이에요 · 받아 둔 장비만 보여요</div>}
      <div className="side-pad">
        <label className="search">
          <Icon name="search" />
          <input
            ref={searchRef}
            id="gear-search" type="search" aria-label="장비 이름, 브랜드 또는 종류로 찾기"
            className="field"
            placeholder="장비 찾기 (이름 · 초성 · 브랜드)"
            value={ui.search}
            data-tip="장비 찾기"
            data-key={isMac ? '⌘F' : 'Ctrl+F'}
            onChange={(e) => {
              setUi({ search: e.target.value, browseSub: null })
              listRef.current?.scrollTo({ top: 0 })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                e.preventDefault()
                if (ui.search) setUi({ search: '' })
                else if (audition) A.cancelAudition()
                else A.closeSidebar()
              }
            }}
          />
        </label>
        <div className="gb-tools">
          <div className="seg" role="radiogroup" aria-label="악기">
            {(
              [
                ['guitar', '기타'],
                ['bass', '베이스'],
                ['all', '전체'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} role="radio" aria-checked={instrument === v} onClick={() => setUi({ browseInstrument: v === inst ? 'auto' : v })}>
                {l}
              </button>
            ))}
          </div>
          <div className="filter-wrap">
            <button className="btn small" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
              필터{nFilters ? ` ${nFilters}` : ''} <Icon name="down" size={12} />
            </button>
            {filterOpen && rows && <FilterPopover rows={rows} onClose={() => setFilterOpen(false)} />}
          </div>
        </div>
        <div className="chips">
          {chips.map(([id, label]) => (
            <button key={id} className="chip-btn" aria-pressed={ui.chips.includes(id)} onClick={() => setUi({ chips: ui.chips.includes(id) ? ui.chips.filter((c) => c !== id) : [...ui.chips, id] })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="gb-cols">
        <div className="gb-cats" role="listbox" aria-label="종류">
          {cats.map((c) => {
            const n = c.id ? (counts.get(c.id) ?? 0) : base.length
            return (
              <button key={c.id ?? 'all'} role="option" aria-selected={cat === c.id} className={`cat${c.group ? ' group' : ''}${n ? '' : ' zero'}`} onClick={() => setUi({ browseSub: c.id })}>
                {c.color && <span className="dot" style={{ background: c.color }} />}
                <span className="cat-name">{c.label}</span>
                <span className="cat-n num">{n}</span>
              </button>
            )
          })}
        </div>
        <div ref={listRef} className="gb-list" role="listbox" aria-label="장비" onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
          {!rows && <p className="side-empty faint">장비 목록을 여는 중…</p>}
          {rows && !results.length && (
            <div className="side-empty">
              <p>{ui.search ? `'${ui.search}' 없음` : '맞는 장비가 없어요'}</p>
              {ui.search && <button className="btn small" onClick={() => setUi({ search: '' })}>검색어 지우기</button>}
              <button className="btn small" onClick={() => setUi({ chips: [], brandFilter: [], browseSub: null, browseInstrument: 'all', sort: 'pick' })}>
                필터 모두 끄기
              </button>
            </div>
          )}
          <div style={{ height: results.length * ROW_H, position: 'relative' }}>
            {results.slice(first, last).map((r, i) => (
              <GearRowView
                key={r.id}
                row={r}
                top={(first + i) * ROW_H}
                active={r.id === active}
                fav={fav.has(r.id)}
                auditioning={audition?.gear === r.id}
                onPick={() => void go(r.id)}
                onCommit={() => void commitNow(r.id)}
              />
            ))}
          </div>
        </div>
      </div>
      <Preview row={activeRow} slot={slot} auditioning={Boolean(audition)} onCommit={() => active && void commitNow(active)} />
    </div>
  )
}

function insertAfterSelection(gear: string) {
  const s = getState()
  const p = currentPreset(s)
  const id = selection(s, p)[0]
  const z = slotOf(p, id)
  const kind = gear.startsWith('amp:') ? 'amp' : gear.startsWith('cab:') ? 'cab' : 'pedal'
  if (kind === 'amp') return A.replaceBlock(p.amp.id, gear)
  if (kind === 'cab') return A.replaceBlock(p.cab.id, gear)
  if (z === 'pre' || z === 'post') {
    const list = z === 'pre' ? p.pre : p.post
    return A.insertGear(gear, z, list.findIndex((b) => b.id === id) + 1)
  }
  if (z === 'cab') return A.insertGear(gear, 'post', 0)
  return A.insertGear(gear, 'pre', p.pre.length)
}

export async function dropGear(gear: string, t: Target) {
  if (!t) return
  await ensureGear([gear]).catch(() => undefined)
  const kind = gear.startsWith('amp:') ? 'amp' : gear.startsWith('cab:') ? 'cab' : 'pedal'
  if (t.kind === 'gap') {
    if (kind !== 'pedal') return A.toast('앰프·캐비닛은 그 블록 위에 놓아 바꿔요')
    A.insertGear(gear, t.zone, t.at)
  } else if (t.kind === 'block') {
    const ok = (t.slot === 'amp' && kind === 'amp') || (t.slot === 'cab' && kind === 'cab') || ((t.slot === 'pre' || t.slot === 'post') && kind === 'pedal')
    if (!ok) return A.toast('같은 종류 블록만 바꿀 수 있어요')
    A.replaceBlock(t.id, gear)
  }
}

function Thumb({ id, h = 36 }: { id: string; h?: number }) {
  const { src, dead, onError } = usePhoto(id)
  if (dead) return <span className="thumb dead" style={{ height: h }} />
  return <img className="thumb" src={src} onError={onError} alt="" loading="lazy" decoding="async" draggable={false} style={{ height: h }} />
}

function GearRowView({ row, top, active, fav, auditioning, onPick, onCommit }: { row: GearRow; top: number; active: boolean; fav: boolean; auditioning: boolean; onPick: () => void; onCommit: () => void }) {
  const sub = row.kind === 'amp' ? (VOICING_BY_ID.get(row.sub)?.ko ?? '앰프') : row.kind === 'cab' ? `캐비닛 ${row.sub}` : (SUB_BY_ID.get(row.sub)?.ko ?? '')
  return (
    <div
      role="option"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      data-gear={row.id}
      className={`gb-row${active ? ' active' : ''}${auditioning ? ' auditioning' : ''}`}
      style={{ top }}
      onPointerDown={(e) => {
        if ((e.target as Element).closest('.fav-btn')) return
        beginDrag(e, { kind: 'gear', gear: row.id, label: row.name }, (t) => void dropGear(row.id, t), onPick)
      }}
      onDoubleClick={onCommit}
      onContextMenu={(e) =>
        menuFromEvent(e, [
          { label: '넣기', run: onCommit },
          { label: fav ? '즐겨찾기 빼기' : '즐겨찾기', run: () => A.toggleFavorite(row.id) },
        ])
      }
    >
      <Thumb id={row.id} />
      <span className="gb-text">
        <span className="gb-brand">{row.brand}</span>
        <span className="gb-model">{row.name}</span>
      </span>
      <span className="gb-meta">
        <span className="faint">{sub}</span>
        {row.caps > 0 && <span className="faint num">캡처 {row.caps}</span>}
      </span>
      <button className={`fav-btn${fav ? ' on' : ''}`} aria-label={fav ? '즐겨찾기 빼기' : '즐겨찾기'} aria-pressed={fav} tabIndex={-1} onClick={() => A.toggleFavorite(row.id)}>
        <Icon name="star" size={12} fill={fav} />
      </button>
    </div>
  )
}

function Preview({ row, slot, auditioning, onCommit }: { row: GearRow | null; slot: Slot | null; auditioning: boolean; onCommit: () => void }) {
  if (!row)
    return (
      <div className="gb-preview empty">
        <p className="faint">{slot ? '선택해서 미리 듣고 Enter로 적용하세요' : '누르면 여기서 보고, 두 번 누르면 넣어요'}</p>
      </div>
    )
  const tags = row.tags.map((t) => (row.kind === 'cab' ? CAB_TAG_KO.get(t) : tagLabel(row.sub, t))).filter(Boolean)
  const sub = row.kind === 'amp' ? `앰프 · ${VOICING_BY_ID.get(row.sub)?.ko ?? ''}` : row.kind === 'cab' ? `캐비닛 ${row.sub}` : (SUB_BY_ID.get(row.sub)?.ko ?? '')
  return (
    <div className="gb-preview">
      <Thumb id={row.id} h={96} />
      <div className="gp-text">
        <span className="gb-brand">{auditioning ? `미리 듣는 중 · ${row.brand}` : row.brand}</span>
        <span className="gp-name">{row.name}</span>
        <span className="faint">{[sub, ...tags].join(' · ')}</span>
        <span className="faint">{row.caps ? `실제 캡처 ${row.caps}개` : row.kind === 'pedal' ? '회로' : '가까운 캡처'}</span>
        <div className="gp-actions">
          <button className="btn small primary" onClick={onCommit}>
            {slot ? '적용' : '넣기'} <span className="kbd">↵</span>
          </button>
          {slot && auditioning && (
            <button className="btn small" onClick={() => A.cancelAudition()}>
              취소 <span className="kbd">esc</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function FilterPopover({ rows, onClose }: { rows: GearRow[]; onClose: () => void }) {
  const ui = useApp((s) => s.ui)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest('.filter-wrap')) onClose()
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [onClose])
  const brands = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(r.brand, (m.get(r.brand) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [rows])
  const shown = brands.filter(([b]) => b.toLowerCase().includes(q.toLowerCase())).slice(0, 60)
  return (
    <div ref={ref} className="popover filter-pop" role="dialog" aria-label="필터">
      <div className="pop-label">브랜드</div>
      <input className="field" placeholder="브랜드 찾기" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <div className="brand-list">
        {shown.map(([b, n]) => (
          <label key={b} className="check">
            <input type="checkbox" checked={ui.brandFilter.includes(b)} onChange={() => setUi({ brandFilter: ui.brandFilter.includes(b) ? ui.brandFilter.filter((x) => x !== b) : [...ui.brandFilter, b] })} />
            <span>{b}</span>
            <span className="faint num">{n}</span>
          </label>
        ))}
      </div>
      <div className="pop-label">정렬</div>
      <div className="seg" role="radiogroup" aria-label="정렬">
        {(
          [
            ['pick', '추천'],
            ['name', '이름'],
            ['brand', '브랜드'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} role="radio" aria-checked={ui.sort === v} onClick={() => setUi({ sort: v })}>
            {l}
          </button>
        ))}
      </div>
      <div className="pop-foot">
        <button className="btn small ghost" onClick={() => setUi({ brandFilter: [], sort: 'pick' })}>
          필터 모두 끄기
        </button>
      </div>
    </div>
  )
}
