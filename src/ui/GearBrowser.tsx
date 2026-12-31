import { useEffect, useMemo, useRef, useState } from 'react'
import * as A from '../app/actions'
import { currentPreset, getState, selection, setUi, useApp, type Slot } from '../app/store'
import { ensureGear, loadRows, type GearRow } from '../gear/catalog'
import { buildIndex, search, type Indexed } from '../gear/search'
import { GROUPS, SUB_BY_ID, VOICING_BY_ID } from '../gear/taxonomy'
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
  const p = currentPreset(getState())
  if (slot.kind === 'insert') return `+ 자리: ${p.layers ? '' : slot.zone === 'pre' ? '앰프 앞 ' : '앰프 뒤 '}${slot.at + 1}번째`
  const b = findBlock(p, slot.id)
  return `바꾸기: ${b ? captionName(b) : ''}`
}

function inCategory(r: GearRow, cat: string | null) {
  if (!cat) return true
  if (cat === 'amp' || cat === 'cab' || cat === 'pedal') return r.kind === cat
  if (r.kind !== 'pedal') return false
  if (cat.startsWith('group:')) return SUB_BY_ID.get(r.sub)?.group === cat.slice(6)
  return r.sub === cat
}

export function GearBrowser() {
  const rows = useRows()
  const ui = useApp((s) => s.ui)
  const inst = useApp((s) => s.instrument)
  const favorites = useApp((s) => s.favorites)
  const recents = useApp((s) => s.recents)
  const slot = ui.slot
  const [active, setActive] = useState<string | null>(null)
  const [scroll, setScroll] = useState(0)
  const [viewH, setViewH] = useState(400)
  const [filterOpen, setFilterOpen] = useState(false)
  const filterButton = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const kind = slotKind(slot) ?? (inst === 'keys' ? 'pedal' : null)

  useEffect(() => {
    searchRef.current?.select()
  }, [slot])

  useEffect(() => {
    setActive(null)
    listRef.current?.scrollTo({ top: 0 })
  }, [ui.browseSub, ui.search, inst, ui.browseInstrument, ui.chips, ui.brandFilter, ui.sort, slot])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setViewH(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const instrument = ui.browseInstrument === 'auto' ? (inst === 'keys' ? 'all' : inst) : ui.browseInstrument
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
  const replacement = slot?.kind === 'replace' ? findBlock(currentPreset(getState()), slot.id) : null
  const similar = kind === 'pedal' && replacement && !cat && !ui.search && ui.sort === 'pick'
    ? gearTitle(replacement).sub : null
  const results = useMemo(() => {
    const list = base.filter(r => inCategory(r, cat))
    // Suggest similar pedals without hiding any other category.
    return similar ? list.sort((a, b) => Number(b.sub === similar) - Number(a.sub === similar)) : list
  }, [base, cat, similar])
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of base) {
      const keys = r.kind === 'pedal' ? ['pedal', r.sub, `group:${SUB_BY_ID.get(r.sub)?.group}`] : [r.kind]
      for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1)
    }
    return m
  }, [base])

  const apply = async (row: GearRow, drop?: Target) => {
    const target: Slot = drop?.kind === 'gap' ? { kind: 'insert', zone: drop.zone, at: drop.at }
      : drop?.kind === 'block' ? { kind: 'replace', id: drop.id }
      : slot ?? defaultSlot(row)
    const ticket = ++request.current
    const key = getState().cur
    setActive(row.id)
    try {
      await ensureGear([row.id])
    } catch {
      if (ticket === request.current && listRef.current) A.toast('장비를 불러오지 못했어요. 다시 선택해 주세요.')
      return
    }
    const s = getState()
    if (!listRef.current?.isConnected || ticket !== request.current || s.cur !== key || s.ui.slot !== slot || !s.ui.sidebar || s.ui.sideTab !== 'gear') return
    if (A.placeGear(row.id, target) && slot) A.finishSlot()
  }

  const step = (d: number) => {
    const i = results.findIndex((r) => r.id === active)
    const next = results[i < 0 && d < 0 ? results.length - 1 : Math.max(0, Math.min(results.length - 1, i + d))]
    if (!next) return
    setActive(next.id)
    const top = results.indexOf(next) * ROW_H
    const el = listRef.current
    if (el && (top < el.scrollTop || top + ROW_H > el.scrollTop + el.clientHeight)) el.scrollTop = top - el.clientHeight / 2
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-gear="${CSS.escape(next.id)}"]`)?.focus())
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('button, select, .filter-pop')) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      step(e.key === 'ArrowDown' ? 1 : -1)
    } else if ((e.key === 'Enter' || (e.key === ' ' && (e.target as Element).closest('[data-gear]'))) && results.length) {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) void apply(results.find(r => r.id === active) ?? results[0])
    }
  }

  const first = Math.max(0, Math.floor(scroll / ROW_H) - 10)
  const last = Math.min(results.length, Math.ceil((scroll + viewH) / ROW_H) + 10)
  const nFilters = ui.brandFilter.length + ui.chips.filter(c => c !== 'fav').length +
    Number(ui.sort !== 'pick') + Number(ui.browseInstrument !== 'auto')
  const favOnly = ui.chips.includes('fav')
  const closeFilter = () => {
    setFilterOpen(false)
    filterButton.current?.focus({ preventScroll: true })
  }
  const count = (id: string) => (counts.get(id) ?? 0).toLocaleString('ko-KR')

  return (
    <div className="gb" onKeyDown={onKey}>
      {slot && (
        <div className="slot-band">
          <span>{slotText(slot)}</span>
          <button
            className="btn small ghost icon"
            aria-label="위치 지정 취소" data-tip="위치 지정 취소" data-key="Esc"
            onClick={A.finishSlot}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      {ui.offline && <div className="offline-band">오프라인</div>}
      <div className="library-search">
        <label className="search">
          <Icon name="search" />
          <input
            ref={searchRef}
            id="gear-search" type="search" aria-label="장비 이름, 브랜드 또는 종류로 찾기"
            className="field"
            placeholder="장비 · 브랜드 찾기"
            value={ui.search}
            data-tip="장비 찾기"
            data-key={isMac ? '⌘F' : 'Ctrl+F'}
            onChange={(e) => {
              setUi({ search: e.target.value })
              listRef.current?.scrollTo({ top: 0 })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.stopPropagation()
                e.preventDefault()
                if (ui.search) setUi({ search: '' })
                else if (slot) A.finishSlot()
                else A.showPresets()
              }
            }}
          />
        </label>
        <button className="btn icon ghost" aria-pressed={favOnly} aria-label="즐겨찾는 장비만 보기" data-tip="즐겨찾는 장비만 보기"
          onClick={() => setUi({ chips: favOnly ? ui.chips.filter(c => c !== 'fav') : [...ui.chips, 'fav'] })}>
          <Icon name="star" fill={favOnly} />
        </button>
      </div>
      <div className="gb-tools">
        {kind === 'amp' || kind === 'cab' ? (
          <span className="gb-kind">{kind === 'amp' ? '앰프' : '캐비닛'} · {base.length.toLocaleString('ko-KR')}</span>
        ) : (
          <select aria-label="장비 종류" className="field gb-kind" value={cat ?? ''} onChange={e => setUi({ browseSub: e.target.value || null })}>
            <option value="">{kind === 'pedal' ? '모든 페달' : '모든 장비'} · {base.length.toLocaleString('ko-KR')}</option>
            {!kind && <>
              <option value="pedal">페달 · {count('pedal')}</option>
              <option value="amp">앰프 · {count('amp')}</option>
              <option value="cab">캐비닛 · {count('cab')}</option>
            </>}
            {GROUPS.map(g => <optgroup label={g.ko} key={g.id}>
              <option value={'group:' + g.id}>{g.ko} 전체 · {count('group:' + g.id)}</option>
              {g.subs.map(id => <option value={id} key={id}>{SUB_BY_ID.get(id)?.ko ?? id} · {count(id)}</option>)}
            </optgroup>)}
          </select>
        )}
        <div className="filter-wrap" onKeyDown={e => {
          if (!filterOpen || e.key !== 'Escape' || e.nativeEvent.isComposing || e.keyCode === 229) return
          e.preventDefault()
          e.stopPropagation()
          closeFilter()
        }}>
          <button ref={filterButton} className="btn small" aria-haspopup="dialog" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
            <Icon name="tune" size={13} />필터{nFilters ? ' ' + nFilters : ''}
          </button>
          {filterOpen && rows && <FilterPopover rows={rows} onDismiss={setFilterOpen} onClose={closeFilter} />}
        </div>
      </div>
      <div className="gb-cols">
        <div ref={listRef} className="gb-list" role="listbox" aria-label="장비" onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
          {!rows && <p className="side-empty faint">장비 목록을 여는 중…</p>}
          {rows && !results.length && (
            <div className="side-empty">
              <p>{ui.search ? `'${ui.search}' 없음` : '맞는 장비가 없어요'}</p>
              {ui.search && <button className="btn small" onClick={() => setUi({ search: '' })}>검색어 지우기</button>}
              <button className="btn small" onClick={() => setUi({ chips: [], brandFilter: [], browseSub: null, browseInstrument: 'auto', sort: 'pick' })}>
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
                tabStop={r.id === (active ?? results[0]?.id)}
                fav={fav.has(r.id)}
                onPick={(t) => void apply(r, t)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function defaultSlot(row: GearRow): Slot {
  const s = getState()
  const p = currentPreset(s)
  if (row.kind !== 'pedal') return { kind: 'replace', id: p[row.kind].id }
  const id = selection(s, p)[0]
  const zone = slotOf(p, id)
  if (zone === 'pre' || zone === 'post') {
    return { kind: 'insert', zone, at: p[zone].findIndex(b => b.id === id) + 1 }
  }
  if (p.layers) return { kind: 'insert', zone: 'post', at: p.post.length }
  const group = SUB_BY_ID.get(row.sub)?.group
  if (zone === 'cab' || group === 'ambience' || group === 'modulation') {
    const eq = p.post.findIndex(b => b.caption === 'MAIN EQ')
    return { kind: 'insert', zone: 'post', at: eq < 0 ? p.post.length : eq }
  }
  return { kind: 'insert', zone: 'pre', at: p.pre.length }
}

function Thumb({ id, h = 36 }: { id: string; h?: number }) {
  const { src, dead, onError } = usePhoto(id)
  if (dead) return <span className="thumb dead" style={{ height: h }} />
  return <img className="thumb" src={src} onError={onError} alt="" loading="lazy" decoding="async" draggable={false} style={{ height: h }} />
}

function GearRowView({ row, top, active, tabStop, fav, onPick }: { row: GearRow; top: number; active: boolean; tabStop: boolean; fav: boolean; onPick: (t?: Target) => void }) {
  const tapped = useRef(false)
  const sub = row.kind === 'amp' ? (VOICING_BY_ID.get(row.sub)?.ko ?? '앰프') : row.kind === 'cab' ? `캐비닛 ${row.sub}` : (SUB_BY_ID.get(row.sub)?.ko ?? '')
  return (
    <div
      role="option"
      aria-selected={active}
      tabIndex={tabStop ? 0 : -1}
      data-gear={row.id}
      className={`gb-row${active ? ' active' : ''}`}
      style={{ top }}
      onPointerDown={(e) => {
        if ((e.target as Element).closest('.fav-btn')) return
        tapped.current = false
        beginDrag(e, { kind: 'gear', gear: row.id, label: row.name }, onPick, () => { tapped.current = true })
      }}
      onClick={e => {
        if ((e.target as Element).closest('.fav-btn')) return
        if (e.detail === 0 || (e.detail === 1 && tapped.current)) onPick()
        tapped.current = false
      }}
      onContextMenu={(e) =>
        menuFromEvent(e, [
          { label: '넣기', run: () => onPick() },
          { label: fav ? '즐겨찾기 빼기' : '즐겨찾기', run: () => A.toggleFavorite(row.id) },
        ])
      }
    >
      <Thumb id={row.id} />
      <span className="gb-text">
        <span className="gb-model">{row.name}</span>
        <span className="gb-brand">{[row.brand, sub].filter(Boolean).join(' · ')}</span>
      </span>

      <button className={`fav-btn${fav ? ' on' : ''}`} aria-label={fav ? '즐겨찾기 빼기' : '즐겨찾기'} aria-pressed={fav} tabIndex={-1} onClick={() => A.toggleFavorite(row.id)}>
        <Icon name="star" size={12} fill={fav} />
      </button>
    </div>
  )
}

function FilterPopover({ rows, onDismiss, onClose }: {
  rows: GearRow[]; onDismiss: (v: boolean) => void; onClose: () => void
}) {
  const ui = useApp((s) => s.ui)
  const inst = useApp(s => s.instrument)
  const own = inst === 'keys' ? 'all' : inst
  const instrument = ui.browseInstrument === 'auto' ? own : ui.browseInstrument
  const chips = [['recent', '최근 사용'], ['caps', '실제 캡처'], ['photo', '사진 노브']]
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>('.field')?.focus({ preventScroll: true })
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest('.filter-wrap')) onDismiss(false)
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [onDismiss])
  const brands = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(r.brand, (m.get(r.brand) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [rows])
  const shown = brands.filter(([b]) => b.toLowerCase().includes(q.toLowerCase())).slice(0, 60)
  return (
    <div ref={ref} className="popover filter-pop" role="dialog" aria-label="필터">
      <div className="filter-head">
        <strong>필터</strong>
        <button className="btn small ghost" onClick={() => { setQ(''); setUi({ chips: [], brandFilter: [], browseInstrument: 'auto', sort: 'pick', browseSub: null }) }}>
          모두 끄기
        </button>
        <button className="btn icon small ghost" aria-label="필터 닫기" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="pop-label">악기</div>
      <div className="seg" role="radiogroup" aria-label="악기">
        {(
          [
            ['guitar', '기타'],
            ['bass', '베이스'],
            ['all', '전체'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} role="radio" aria-checked={instrument === v} onClick={() => setUi({ browseInstrument: v === own ? 'auto' : v })}>
            {l}
          </button>
        ))}
      </div>
      <div className="chips">
        {chips.map(([id, label]) => (
          <button key={id} className="chip-btn" aria-pressed={ui.chips.includes(id)}
            onClick={() => setUi({ chips: ui.chips.includes(id) ? ui.chips.filter(c => c !== id) : [...ui.chips, id] })}>{label}</button>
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
      <div className="pop-label">브랜드</div>
      <input className="field" aria-label="브랜드 찾기" placeholder="브랜드 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="brand-list">
        {shown.map(([b, n]) => (
          <label key={b} className="check">
            <input type="checkbox" checked={ui.brandFilter.includes(b)} onChange={() => setUi({ brandFilter: ui.brandFilter.includes(b) ? ui.brandFilter.filter((x) => x !== b) : [...ui.brandFilter, b] })} />
            <span>{b}</span>
            <span className="faint num">{n}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
