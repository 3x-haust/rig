import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { loadRows, type GearKind, type GearRow } from '../audio/catalog'
import { PEDAL_PREFIX } from '../audio/pedal'
import { MODEL_BY_ID } from '../audio/models'
import { AMP_COLOR, CAB_COLOR, GROUPS, SUB_BY_ID, VOICINGS, VOICING_BY_ID, colorOfSub, fitsMode, subOf, tagLabel, type InstrumentMode } from '../audio/taxonomy'
import { usePhoto } from '../ui/PhotoPedal'
import type { Zone } from './blocks'
import { useLinks } from '../t3k/links'

export type BrowseZone = Zone | 'amp' | 'cab'

interface Item {
  model: string
  id?: string
  kind: GearKind
  brand: string
  name: string
  sub: string
  inst: 'guitar' | 'bass' | 'both'
  caps: number
  hay: string
}

const EXTRA: [string, GearKind, string, 'guitar' | 'bass' | 'both'][] = [
  ['nam-capture', 'pedal', 'capture', 'both'],
  ['ir-reverb', 'pedal', 'reverb', 'both'],
  ['boss-fv500', 'pedal', 'volume', 'both'],
  ['isp-decimator', 'pedal', 'gate', 'both'],
  ['nam-amp', 'amp', 'file', 'both'],
  ['ir-cab', 'cab', 'file', 'both'],
]

const FILE_KO: Record<string, string> = { amp: '캡처 파일', cab: 'IR 파일' }
const subKo = (kind: GearKind, sub: string) => (sub === 'file' ? FILE_KO[kind] : kind === 'amp' ? (VOICING_BY_ID.get(sub)?.ko ?? sub) : kind === 'cab' ? sub : (SUB_BY_ID.get(sub)?.ko ?? sub))
const subColor = (kind: GearKind, sub: string) => (kind === 'amp' ? AMP_COLOR : kind === 'cab' ? CAB_COLOR : colorOfSub(sub))

function toItems(rows: GearRow[]): Item[] {
  return [
    ...rows.map((r) => {
      const sub = r.kind === 'pedal' ? subOf({ subcategory: r.sub, category: r.sub }) : r.sub
      const tags = r.tags.map((t) => (r.kind === 'pedal' ? (tagLabel(sub, t) ?? t) : t)).join(' ')
      return {
        model: PEDAL_PREFIX + r.id,
        id: r.id,
        kind: r.kind,
        brand: r.brand,
        name: r.name,
        sub,
        inst: r.inst,
        caps: r.caps,
        hay: `${r.brand} ${r.name} ${r.id} ${subKo(r.kind, sub)} ${sub} ${tags}`.toLowerCase(),
      }
    }),
    ...EXTRA.flatMap(([id, kind, sub, inst]) => {
      const m = MODEL_BY_ID.get(id)
      return m ? [{ model: id, kind, brand: m.brand, name: m.name, sub, inst, caps: 0, hay: `${m.brand} ${m.name} ${m.blurb} ${subKo(kind, sub)} ${sub}`.toLowerCase() }] : []
    }),
  ]
}

let cached: Item[] | null = null
function useItems() {
  const [items, setItems] = useState<Item[] | null>(cached)
  useEffect(() => {
    if (cached) return
    let live = true
    void loadRows().then((r) => {
      cached ??= toItems(r)
      if (live) setItems(cached)
    })
    return () => {
      live = false
    }
  }, [])
  return items
}

const PAGE = 120

function Thumb({ id }: { id?: string }) {
  const { src, onError } = usePhoto(id ?? '')
  if (!id) return <span className="br-thumb none">FILE</span>
  return (
    <span className="br-thumb">
      <img src={src} onError={onError} alt="" loading="lazy" draggable={false} />
    </span>
  )
}

const GROUP_OF = new Map(GROUPS.flatMap((g) => g.subs.map((s) => [s, g.id] as const)))
const PRE_FIRST = ['drive', 'dynamics', 'filter', 'pitch']
const LOOP_FIRST = ['ambience', 'modulation']

const SPEAKERS = ['1x8', '1x10', '1x12', '2x10', '2x12', '4x10', '4x12', '1x15', '8x10']

export function Browser({
  zone,
  replacing,
  mode,
  onZone,
  onPick,
  onClose,
}: {
  zone: BrowseZone
  replacing?: string
  mode: InstrumentMode
  onZone: (z: Zone) => void
  onPick: (model: string) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [sub, setSub] = useState('')
  const [brand, setBrand] = useState('')
  const [inst, setInst] = useState<InstrumentMode | 'all'>(mode)
  const [onlyCap, setOnlyCap] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [hi, setHi] = useState(0)
  const dq = useDeferredValue(q)
  const links = useLinks()
  const listRef = useRef<HTMLUListElement>(null)
  const all = useItems()
  const kind: GearKind = zone === 'amp' ? 'amp' : zone === 'cab' ? 'cab' : 'pedal'

  useEffect(() => {
    setSub('')
    setBrand('')
  }, [kind])

  useEffect(() => setInst(mode), [mode])
  useEffect(() => {
    setLimit(PAGE)
    setHi(0)
    listRef.current?.scrollTo(0, 0)
  }, [dq, sub, brand, inst, onlyCap])

  const base = useMemo(() => {
    const words = dq.toLowerCase().split(/\s+/).filter(Boolean)
    return (all ?? []).filter((x) => x.kind === kind && fitsMode(x.inst, inst) && (!onlyCap || x.caps > 0 || (x.id && links.has(x.id))) && words.every((w) => x.hay.includes(w)))
  }, [all, kind, dq, inst, onlyCap, links])

  const cats = useMemo(() => {
    if (kind === 'pedal') return GROUPS.map((g) => ({ id: g.id, ko: g.ko, subs: g.subs }))
    if (kind === 'amp')
      return [
        { id: 'g', ko: '기타 앰프', subs: VOICINGS.filter((v) => v.instrument !== 'bass').map((v) => v.id) },
        { id: 'b', ko: '베이스 앰프', subs: VOICINGS.filter((v) => v.instrument === 'bass').map((v) => v.id) },
        { id: 'f', ko: '내 파일', subs: ['file'] },
      ]
    const seen = new Set(base.map((x) => x.sub))
    const spk = [...SPEAKERS.filter((x) => seen.has(x)), ...[...seen].filter((x) => x !== 'file' && !SPEAKERS.includes(x))]
    return [
      { id: 's', ko: '스피커', subs: spk },
      { id: 'f', ko: '내 파일', subs: ['file'] },
    ]
  }, [kind, base])

  const subCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of base) m.set(x.sub, (m.get(x.sub) ?? 0) + 1)
    return m
  }, [base])

  const inSub = useMemo(() => (sub ? base.filter((x) => x.sub === sub) : base), [base, sub])

  const brands = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of inSub) m.set(x.brand, (m.get(x.brand) ?? 0) + 1)
    return [...m].sort((a, b) => a[0].localeCompare(b[0]))
  }, [inSub])

  const list = useMemo(() => {
    const first = zone === 'loop' ? LOOP_FIRST : PRE_FIRST
    const rank = (x: Item) => {
      const i = first.indexOf(GROUP_OF.get(x.sub) ?? '')
      return i < 0 ? first.length : i
    }
    return [...(brand ? inSub.filter((x) => x.brand === brand) : inSub)].sort(
      (a, b) => (kind === 'pedal' && !sub ? rank(a) - rank(b) : 0) || Number(b.caps > 0) - Number(a.caps > 0) || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name),
    )
  }, [inSub, brand, zone, kind, sub])

  useEffect(() => {
    if (brand && !brands.some(([b]) => b === brand)) setBrand('')
  }, [brands, brand])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setHi((h) => Math.max(0, Math.min(list.length - 1, h + (e.key === 'ArrowDown' ? 1 : -1))))
      } else if (e.key === 'Enter' && list[hi]) onPick(list[hi].model)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, list, hi, onPick])

  useEffect(() => {
    listRef.current?.querySelector('.hi')?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  return (
    <div className="br">
      <div className="br-top">
        <span className="br-title">{kind === 'amp' ? '앰프 고르기' : kind === 'cab' ? '캐비닛 고르기' : replacing ? '장비 바꾸기' : '블록 넣기'}</span>
        <label className="lcd-field">
          <span>찾기</span>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 브랜드 · 종류" spellCheck={false} />
        </label>
        <div className="lcd-tabs" role="radiogroup" aria-label="악기">
          {(
            [
              ['guitar', '기타'],
              ['bass', '베이스'],
              ['all', '전체'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={inst === id ? 'on' : ''} onClick={() => setInst(id)}>
              {label}
            </button>
          ))}
        </div>
        <button className={`lcd-toggle${onlyCap ? ' on' : ''}`} onClick={() => setOnlyCap((v) => !v)}>
          <i />
          실제 캡처만
        </button>
        {!replacing && kind === 'pedal' && (
          <div className="lcd-tabs" role="radiogroup" aria-label="놓을 곳">
            <button className={zone === 'pre' ? 'on' : ''} onClick={() => onZone('pre')}>
              앰프 앞
            </button>
            <button className={zone === 'loop' ? 'on' : ''} onClick={() => onZone('loop')}>
              FX 루프
            </button>
          </div>
        )}
        <button className="lcd-btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <div className="br-cols">
        <ul className="br-col br-cats">
          <li>
            <button className={sub === '' ? 'on' : ''} onClick={() => setSub('')}>
              <span>전체</span>
              <em>{base.length}</em>
            </button>
          </li>
          {cats.map((g) => {
            const subs = g.subs.filter((s) => subCount.get(s))
            if (!subs.length) return null
            return (
              <li key={g.id} className="br-group">
                <span className="br-group-name">{g.ko}</span>
                <ul>
                  {subs.map((s) => (
                    <li key={s}>
                      <button className={sub === s ? 'on' : ''} onClick={() => setSub(s === sub ? '' : s)}>
                        <i style={{ background: subColor(kind, s) }} />
                        <span>{subKo(kind, s)}</span>
                        <em>{subCount.get(s)}</em>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>
        <ul className="br-col br-brands">
          <li>
            <button className={brand === '' ? 'on' : ''} onClick={() => setBrand('')}>
              <span>모든 브랜드</span>
              <em>{inSub.length}</em>
            </button>
          </li>
          {brands.map(([b, n]) => (
            <li key={b}>
              <button className={brand === b ? 'on' : ''} onClick={() => setBrand(b === brand ? '' : b)}>
                <span>{b}</span>
                <em>{n}</em>
              </button>
            </li>
          ))}
        </ul>
        <ul className="br-col br-models" ref={listRef}>
          {!all && <li className="br-empty">목록 불러오는 중…</li>}
          {all && list.length === 0 && <li className="br-empty">맞는 장비가 없어요</li>}
          {list.slice(0, limit).map((x, i) => (
            <li key={x.model}>
              <button className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onClick={() => onPick(x.model)}>
                <Thumb id={x.id} />
                <span className="br-name">
                  <small>{x.brand}</small>
                  {x.name}
                </span>
                <span className="br-tags">
                  {x.inst !== 'guitar' && <span className="tag">{x.inst === 'bass' ? '베이스' : '기타·베이스'}</span>}
                  {x.id && links.has(x.id) && <span className="tag t3k">T3K</span>}
                  {x.caps > 0 && <span className="tag cap">캡처 {x.caps}</span>}
                </span>
                <span className="br-sub" style={{ color: subColor(x.kind, x.sub) }}>
                  {subKo(x.kind, x.sub)}
                </span>
              </button>
            </li>
          ))}
          {list.length > limit && (
            <li>
              <button className="br-more" onClick={() => setLimit((l) => l + PAGE)}>
                {list.length - limit}개 더 보기
              </button>
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}
