import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { BRANDS, CATEGORY_KO, CATEGORY_ORDER, PEDALS, capturesOf, type CatalogPedal } from '../audio/catalog'
import { PEDAL_PREFIX } from '../audio/pedal'
import { MODEL_BY_ID } from '../audio/models'
import { pedalSize, usePhoto } from './PhotoPedal'
import type { Zone } from './Board'

const SHOP_PPI = 26

const EXTRA = ['nam-capture', 'ir-reverb', 'boss-fv500', 'isp-decimator']

function Item({ p, onPick }: { p: CatalogPedal; onPick: () => void }) {
  const { src, onError } = usePhoto(p.id)
  const { W, H } = pedalSize(p, SHOP_PPI)
  const caps = capturesOf(p).length
  return (
    <button className="shelf-item" onClick={onPick} title={`${p.brand} ${p.name} — 눌러서 보드에 놓기`}>
      <span className="shelf-photo" style={{ width: W, height: H }}>
        <img src={src} onError={onError} alt="" width={W} height={H} loading="lazy" draggable={false} />
        {caps > 0 && (
          <span className="tag-cap" title={`실제 캡처 ${caps}개`}>
            <i>캡처</i>
            {caps}
          </span>
        )}
      </span>
      <span className="shelf-name">
        <b>{p.brand}</b>
        {p.name}
      </span>
    </button>
  )
}

export function Shop({ zone, onPick, onClose }: { zone: Zone; onPick: (model: string, zone: Zone) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [brand, setBrand] = useState('')
  const [onlyCap, setOnlyCap] = useState(false)
  const [to, setTo] = useState<Zone>(zone)
  const dq = useDeferredValue(q)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of PEDALS) m.set(p.category, (m.get(p.category) ?? 0) + 1)
    return m
  }, [])

  const list = useMemo(() => {
    const words = dq.toLowerCase().split(/\s+/).filter(Boolean)
    return PEDALS.filter((p) => {
      if (cat && p.category !== cat) return false
      if (brand && p.brand !== brand) return false
      if (onlyCap && !p.captures.length) return false
      if (!words.length) return true
      const hay = `${p.brand} ${p.name} ${p.id} ${CATEGORY_KO[p.category] ?? ''} ${p.category}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    }).sort((a, b) => Number(b.captures.length > 0) - Number(a.captures.length > 0) || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name))
  }, [dq, cat, brand, onlyCap])

  return (
    <div className="shop-back" onClick={onClose}>
      <div className="shop" onClick={(e) => e.stopPropagation()}>
        <div className="shop-top">
          <div className="shop-title">페달 가게</div>
          <input className="shop-search" autoFocus placeholder="이름·브랜드 찾기 (예: tube screamer, 딜레이)" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="shop-select" value={brand} onChange={(e) => setBrand(e.target.value)} aria-label="브랜드">
            <option value="">모든 브랜드</option>
            {BRANDS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={onlyCap} onChange={(e) => setOnlyCap(e.target.checked)} />
            <span className="cap-dot" />
            캡처 있는 것만
          </label>
          <div className="shop-to">
            <span>놓을 곳</span>
            <button className={to === 'pre' ? 'on' : ''} onClick={() => setTo('pre')}>
              앰프 앞
            </button>
            <button className={to === 'loop' ? 'on' : ''} onClick={() => setTo('loop')}>
              FX 루프
            </button>
          </div>
          <button className="btn ghost small" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="shop-cats">
          <button className={cat === '' ? 'on' : ''} onClick={() => setCat('')}>
            전체 <span className="n">{PEDALS.length}</span>
          </button>
          {CATEGORY_ORDER.filter((c) => counts.get(c)).map((c) => (
            <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c === cat ? '' : c)}>
              {CATEGORY_KO[c]} <span className="n">{counts.get(c)}</span>
            </button>
          ))}
        </div>
        <div className="shop-wall">
          {list.length === 0 && <p className="dim shop-empty">맞는 페달이 없어요.</p>}
          <div className="shelf">
            {list.map((p) => (
              <Item key={p.id} p={p} onPick={() => onPick(PEDAL_PREFIX + p.id, to)} />
            ))}
          </div>
          {!q && !cat && !brand && !onlyCap && (
            <div className="shop-extra">
              <h3 className="shop-h">사진 없는 기본 장비</h3>
              {EXTRA.map((id) => {
                const m = MODEL_BY_ID.get(id)
                if (!m) return null
                return (
                  <button key={id} className="extra-item" onClick={() => onPick(id, to)}>
                    <b>{m.brand}</b>
                    <span>{m.name}</span>
                    <span className="extra-blurb">{m.blurb}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
