import { useEffect, useRef, useState } from 'react'
import type { Patch } from '../audio/rig'

export const BANK = 6

export const patchNo = (i: number) => `${String(Math.floor(i / BANK) + 1).padStart(2, '0')}-${(i % BANK) + 1}`

export function Patches({
  patches,
  cur,
  onLoad,
  onRename,
  onDup,
  onNew,
  onDelete,
  onReset,
  onClose,
}: {
  patches: (Patch & { instrument?: string })[]
  cur: number
  onLoad: (i: number) => void
  onRename: (name: string) => void
  onDup: () => void
  onNew: () => void
  onDelete: () => void
  onReset: () => void
  onClose: () => void
}) {
  const [edit, setEdit] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const banks = Math.ceil(patches.length / BANK)
  const p = patches[cur]

  useEffect(() => {
    listRef.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' })
  }, [cur])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input')) return
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowDown') onLoad(Math.min(patches.length - 1, cur + 1))
      if (e.key === 'ArrowUp') onLoad(Math.max(0, cur - 1))
      if (e.key === 'Enter') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onLoad, cur, patches.length])

  return (
    <div className="pl">
      <div className="pl-now">
        <div className="pl-no">{patchNo(cur)}</div>
        {edit ? (
          <input
            className="pl-name-in"
            defaultValue={p.name}
            autoFocus
            maxLength={20}
            spellCheck={false}
            onBlur={(e) => {
              onRename(e.target.value.trim().toUpperCase() || p.name)
              setEdit(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setEdit(false)
            }}
          />
        ) : (
          <div className="pl-name" onDoubleClick={() => setEdit(true)}>
            {p.name}
          </div>
        )}
        <div className="pl-meta">
          {p.instrument === 'bass' ? '베이스 패치' : '기타 패치'} · 블록 {p.pre.length + p.loop.length + 2}개 · 볼륨 {p.volume > 0 ? '+' : ''}
          {p.volume.toFixed(1)} dB
        </div>
        <div className="pl-keys">
          <button className="lcd-btn" onClick={() => setEdit(true)}>
            이름 바꾸기
          </button>
          <button className="lcd-btn" onClick={onDup}>
            복제
          </button>
          <button className="lcd-btn" onClick={onNew}>
            새 패치
          </button>
          <button className="lcd-btn" onClick={onDelete} disabled={patches.length <= 1}>
            지우기
          </button>
          <button className="lcd-btn" onClick={onReset}>
            처음 상태로
          </button>
        </div>
        <p className="pl-hint">↑↓ 로 고르고 Enter 로 돌아가요. 바꾼 내용은 바로 저장돼요.</p>
      </div>
      <div className="pl-list" ref={listRef}>
        {Array.from({ length: banks }, (_, k) => (
          <section key={k} className="pl-bank">
            <h4>BANK {String(k + 1).padStart(2, '0')}</h4>
            <ol>
              {patches.slice(k * BANK, k * BANK + BANK).map((x, j) => {
                const i = k * BANK + j
                return (
                  <li key={x.id}>
                    <button className={i === cur ? 'cur' : ''} onClick={() => onLoad(i)} onDoubleClick={onClose}>
                      <span className="pl-i">{patchNo(i)}</span>
                      <span className="pl-n">{x.name}</span>
                      {x.instrument === 'bass' && <span className="tag">B</span>}
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}
