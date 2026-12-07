import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { PEDALS, capturesOf, type CatalogPedal } from '../audio/catalog'
import { PEDAL_PREFIX } from '../audio/pedal'
import { MODEL_BY_ID } from '../audio/models'
import { GROUPS, SUB_BY_ID, colorOfSub, fitsMode, instrumentOf, subOf, tagLabel, tagsOf, type InstrumentMode } from '../audio/taxonomy'
import { usePhoto } from '../ui/PhotoPedal'
import type { Zone } from './blocks'
import { useLinks } from '../t3k/links'

interface Item {
  model: string
  brand: string
  name: string
  sub: string
  inst: 'guitar' | 'bass' | 'both'
  caps: number
  pedal?: CatalogPedal
  hay: string
}

const EXTRA: [string, string, 'guitar' | 'bass' | 'both'][] = [
  ['nam-capture', 'capture', 'both'],
  ['ir-reverb', 'reverb', 'both'],
  ['boss-fv500', 'volume', 'both'],
  ['isp-decimator', 'gate', 'both'],
]

const ITEMS: Item[] = [
  ...PEDALS.map((p) => {
    const sub = subOf(p)
    const tags = tagsOf(p)
      .map((t) => tagLabel(sub, t) ?? t)
      .join(' ')
    return {
      model: PEDAL_PREFIX + p.id,
      brand: p.brand,
      name: p.name,
      sub,
      inst: instrumentOf(p),
      caps: capturesOf(p).length,
      pedal: p,
      hay: `${p.brand} ${p.name} ${p.id} ${SUB_BY_ID.get(sub)?.ko ?? ''} ${sub} ${p.category} ${tags}`.toLowerCase(),
    }
  }),
  ...EXTRA.flatMap(([id, sub, inst]) => {
    const m = MODEL_BY_ID.get(id)
    return m ? [{ model: id, brand: m.brand, name: m.name, sub, inst, caps: 0, hay: `${m.brand} ${m.name} ${m.blurb} ${SUB_BY_ID.get(sub)?.ko ?? ''} ${sub}`.toLowerCase() }] : []
  }),
]

const PAGE = 120

function Thumb({ p }: { p?: CatalogPedal }) {
  const { src, onError } = usePhoto(p?.id ?? '')
  if (!p) return <span className="br-thumb none">FILE</span>
  return (
    <span className="br-thumb">
      <img src={src} onError={onError} alt="" loading="lazy" draggable={false} />
    </span>
  )
}

export function Browser({
  zone,
  replacing,
  mode,
  onZone,
  onPick,
  onClose,
}: {
  zone: Zone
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

  useEffect(() => setInst(mode), [mode])
  useEffect(() => {
    setLimit(PAGE)
    setHi(0)
    listRef.current?.scrollTo(0, 0)
  }, [dq, sub, brand, inst, onlyCap])

  const base = useMemo(() => {
    const words = dq.toLowerCase().split(/\s+/).filter(Boolean)
    return ITEMS.filter((x) => fitsMode(x.inst, inst) && (!onlyCap || x.caps > 0 || (x.pedal && links.has(x.pedal.id))) && words.every((w) => x.hay.includes(w)))
  }, [dq, inst, onlyCap, links])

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

  const list = useMemo(
    () =>
      [...(brand ? inSub.filter((x) => x.brand === brand) : inSub)].sort(
        (a, b) => Number(b.caps > 0) - Number(a.caps > 0) || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name),
      ),
    [inSub, brand],
  )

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
        <span className="br-title">{replacing ? '장비 바꾸기' : '블록 넣기'}</span>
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
        {!replacing && (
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
          {GROUPS.map((g) => {
            const subs = g.subs.filter((s) => subCount.get(s))
            if (!subs.length) return null
            return (
              <li key={g.id} className="br-group">
                <span className="br-group-name">{g.ko}</span>
                <ul>
                  {subs.map((s) => (
                    <li key={s}>
                      <button className={sub === s ? 'on' : ''} onClick={() => setSub(s === sub ? '' : s)}>
                        <i style={{ background: colorOfSub(s) }} />
                        <span>{SUB_BY_ID.get(s)?.ko ?? s}</span>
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
          {list.length === 0 && <li className="br-empty">맞는 장비가 없어요</li>}
          {list.slice(0, limit).map((x, i) => (
            <li key={x.model}>
              <button className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onClick={() => onPick(x.model)}>
                <Thumb p={x.pedal} />
                <span className="br-name">
                  <small>{x.brand}</small>
                  {x.name}
                </span>
                <span className="br-tags">
                  {x.inst !== 'guitar' && <span className="tag">{x.inst === 'bass' ? '베이스' : '기타·베이스'}</span>}
                  {x.pedal && links.has(x.pedal.id) && <span className="tag t3k">T3K</span>}
                  {x.caps > 0 && <span className="tag cap">캡처 {x.caps}</span>}
                </span>
                <span className="br-sub" style={{ color: colorOfSub(x.sub) }}>
                  {SUB_BY_ID.get(x.sub)?.ko}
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
