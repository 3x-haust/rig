import { useEffect } from 'react'
import { CATEGORY_LABEL, PEDAL_MODELS, defaultParams } from '../audio/models'
import { Pedal } from './Pedal'

const ORDER = ['dynamics', 'filter', 'drive', 'capture', 'eq', 'mod', 'delay', 'reverb', 'utility']

export function Shop({ onPick, onClose, zone }: { onPick: (model: string) => void; onClose: () => void; zone: 'pre' | 'loop' }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet wide" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{zone === 'pre' ? '앰프 앞 보드에' : 'FX 루프에'} 페달 추가</h2>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="sheet-body shop">
          {ORDER.map((cat) => {
            const list = PEDAL_MODELS.filter((m) => m.category === cat)
            if (!list.length) return null
            return (
              <section key={cat}>
                <h3>{CATEGORY_LABEL[cat]}</h3>
                <div className="shop-row">
                  {list.map((m) => (
                    <div
                      key={m.id}
                      className="shop-item"
                      role="button"
                      tabIndex={0}
                      onClick={() => onPick(m.id)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(m.id)}
                    >
                      <div className="shop-pedal">
                        <Pedal preview b={{ uid: m.id, model: m.id, on: true, params: defaultParams(m) }} def={m} onToggle={() => {}} onParam={() => {}} />
                      </div>
                      <div className="shop-name">
                        <b>{m.brand}</b> {m.name}
                      </div>
                      <div className="shop-blurb">{m.blurb}</div>
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
