import { useEffect, useRef, useState } from 'react'
import * as A from '../../app/actions'
import { sendKey, shiftOctave, TYPING, typingLabel } from '../../app/keyboard'
import { saveSettings } from '../../app/settings'
import { currentPreset, selection, useApp } from '../../app/store'
import { frame, subscribeFrames } from '../../engine/frames'
import { INSTRUMENT, noteName } from '../../keys/instruments'
import type { Layer } from '../../model/types'
import { Icon } from '../Icon'
import { FIRST, keyAt, KEYS, LAST, span } from './layout'

/** The playable keyboard with the reach of every layer above it. */
export function KeyboardStrip({ height }: { height: number }) {
  const layers = useApp((s) => currentPreset(s).layers) ?? []
  const sel = useApp((s) => selection(s)[0])
  const typing = useApp((s) => s.settings.typing)
  const base = useApp((s) => s.ui.typingBase)
  const keys = useRef<HTMLDivElement>(null)
  const pressed = useRef<number | null>(null)
  const [pedal, setPedal] = useState(frame.current.pedal)

  useEffect(() => {
    let lit = new Set<number>()
    return subscribeFrames((f) => {
      setPedal(Boolean(f.pedal))
      const now = new Set(f.keys ?? [])
      const el = keys.current
      if (el) for (const n of new Set([...lit, ...now])) {
        if (lit.has(n) !== now.has(n)) el.querySelector(`[data-key="${n}"]`)?.toggleAttribute('data-down', now.has(n))
      }
      lit = now
    })
  }, [])

  const press = (e: React.PointerEvent) => {
    const r = keys.current!.getBoundingClientRect()
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
    const key = keyAt((e.clientX - r.left) / r.width, y)
    if (key === pressed.current) return
    release()
    pressed.current = key
    sendKey({ op: 'on', key, vel: Math.round(55 + y * 65) })
  }
  const release = () => {
    if (pressed.current !== null) sendKey({ op: 'off', key: pressed.current })
    pressed.current = null
  }
  useEffect(() => release, [])

  return (
    <section className="keybed" style={{ height }} aria-label="건반">
      <div className="kb-side">
        <button className="kb-type" aria-pressed={typing} aria-label="컴퓨터 키보드로 연주" data-tip={typing ? '글자 키로 연주 끄기' : '글자 키로 연주'} onClick={() => saveSettings({ typing: !typing })}>
          <Icon name="keys" size={18} />
        </button>
        <div className="kb-oct" role="group" aria-label="옥타브">
          <button aria-label="한 옥타브 아래" data-tip="한 옥타브 아래" data-key="Z" onClick={() => shiftOctave(-1)}>−</button>
          <span className="num">{noteName(base)}</span>
          <button aria-label="한 옥타브 위" data-tip="한 옥타브 위" data-key="X" onClick={() => shiftOctave(1)}>+</button>
        </div>
        <button className="kb-pedal" aria-pressed={pedal} onClick={() => { setPedal(!pedal); sendKey({ op: 'pedal', on: !pedal }) }}>서스테인</button>
      </div>
      <div className="kb-main">
        <div className="kb-ranges">
          {layers.map((l) => <Range key={l.id} layer={l} selected={l.id === sel} board={keys} />)}
        </div>
        <div className="kb-keys" ref={keys}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return
            e.currentTarget.setPointerCapture(e.pointerId)
            press(e)
          }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) press(e) }}
          onLostPointerCapture={release}>
          {KEYS.map((k) => {
            const i = typing ? k.note - base : -1
            return (
              <span key={k.note} data-key={k.note} className={k.black ? 'black' : 'white'} style={{ left: `${k.left * 100}%`, width: `${k.width * 100}%` }}>
                {i >= 0 && i < TYPING.length ? typingLabel(i) : k.note % 12 === 0 && (!typing || i < 0 || i >= TYPING.length) ? <i>{noteName(k.note)}</i> : null}
              </span>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function Range({ layer: l, selected, board }: { layer: Layer; selected: boolean; board: React.RefObject<HTMLDivElement | null> }) {
  const { left, width } = span(l.lo, l.hi)
  const name = INSTRUMENT[l.kind].name
  const set = (end: 'lo' | 'hi', key: number, group: string) => {
    // Both ends of the keyboard mean everything beyond them too.
    const v = key <= FIRST && end === 'lo' ? 0 : key >= LAST && end === 'hi' ? 127 : key
    if (end === 'lo') A.setLayer(l.id, { lo: Math.min(v, l.hi) }, '건반 범위', group)
    else A.setLayer(l.id, { hi: Math.max(v, l.lo) }, '건반 범위', group)
  }
  const handle = (end: 'lo' | 'hi') => {
    const at = l[end]
    let group = ''
    return (
      <span className={`kb-end ${end}`} role="slider" tabIndex={0} aria-label={`${name} ${end === 'lo' ? '가장 낮은' : '가장 높은'} 건반`}
        aria-valuemin={0} aria-valuemax={127} aria-valuenow={at} aria-valuetext={noteName(at)}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.dataset.group = A.newGesture()
          A.select(l.id)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const r = board.current!.getBoundingClientRect()
          group = e.currentTarget.dataset.group ?? ''
          set(end, keyAt((e.clientX - r.left) / r.width), group)
        }}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
          if (!d) return
          e.preventDefault()
          e.stopPropagation()
          set(end, Math.max(FIRST, Math.min(LAST, at)) + d, `range:${l.id}:${end}`)
        }}>
        {at > FIRST && at < LAST && <span className="num">{noteName(at)}</span>}
      </span>
    )
  }
  return (
    <div className="kb-lane">
      <div className="kb-range" data-selected={selected} data-on={l.on} style={{ left: `${left * 100}%`, width: `${width * 100}%` }} onPointerDown={() => A.select(l.id)}>
        {handle('lo')}
        <span className="kb-name">{name}</span>
        {handle('hi')}
      </div>
    </div>
  )
}
