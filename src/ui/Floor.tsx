import { useEffect, useRef, useState } from 'react'
import * as A from '../app/actions'
import { commit } from '../app/edit'
import { currentPreset, displayName, getState, isEmptySlot, playingPreset, presetAt, setUi, useApp, type FootMode } from '../app/store'
import { frame } from '../engine/frames'
import { captionName, gearInfo, gearTitle } from '../gear/model'
import { BANK, bankKey, findBlock, isFactory, keyIndex, presetNo, stompsOf, type Preset } from '../model/types'
import { factorySync } from '../model/factory'
import { menuFromEvent } from './ContextMenu'
import type { Layout } from './App'
import { bassParts } from '../model/worshipBass'
import { parts } from '../model/worship'

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']
const MODE_KO: Record<FootMode, string> = { stomp: '스톰프', scene: '장면', preset: '프리셋' }

interface Cell {
  key: string
  big: string
  small: string
  hint?: string
  on: boolean
  color?: string
  empty?: boolean
  edited?: boolean
  down: () => void
  strip?: () => void
  up?: () => void
  long?: () => void
  menu?: (e: React.MouseEvent) => void
  ledRef?: React.RefObject<HTMLSpanElement | null>
  blink?: boolean
}

function stompCell(p: Preset, i: number, linking: number | null): Omit<Cell, 'down'> {
  const ids = p.stomps[i] ?? []
  const blocks = ids.map((id) => findBlock(p, id)).filter((b): b is NonNullable<typeof b> => Boolean(b))
  if (!blocks.length) return { key: LETTERS[i], big: linking === i ? '고르는 중' : '+', small: linking === i ? 'esc 취소' : '연결하기', on: false, empty: true }
  const name = p.stompNames[i]
  const first = blocks[0]
  const t = gearTitle(first)
  return {
    key: LETTERS[i],
    big: name ?? (blocks.length > 1 ? 'MULTI' : captionName(first)),
    small: blocks.length > 1 ? blocks.map((b) => captionName(b)).join(' · ') : t.subKo,
    on: blocks.some((b) => b.on),
    color: blocks.length > 1 ? '#d9d2c2' : (gearInfo(first.gear)?.color ?? t.color),
  }
}

export function Floor({ layout }: { layout: Layout }) {
  const s = useApp((x) => x)
  const p = playingPreset(s)
  const bass = p.instrument === 'bass'
  const sceneLabels = bass ? ['WARM', 'CLEAN', 'PUNCH', 'BODY', 'LIFT', 'AIR'] : ['CLEAN', 'DELAY', 'DRIVE', 'WIDE', 'BOOST', 'CLOUD']
  const worship = (bass ? bassParts : parts).every((name,i) => p.sceneNames[i] === name)
  const mode = s.footMode
  const tapLed = useRef<HTMLSpanElement>(null)
  const short = layout.floor === 64
  const tall = layout.floor === 168

  useEffect(() => {
    let raf = 0
    let lastBeat: number | null = null
    let localAt = performance.now()
    const loop = () => {
      raf = requestAnimationFrame(loop)
      if (document.hidden) return
      const st = getState()
      const beat = frame.current.beat
      const now = performance.now()
      let flash = false
      if (st.metronome.on && beat !== null) {
        if (beat !== lastBeat) {
          lastBeat = beat
          localAt = now
        }
        flash = now - localAt < 100
      } else if (st.metronome.on) {
        const period = 60000 / (st.metronome.bpm || 120)
        flash = (now - localAt) % period < 100
      }
      tapLed.current?.classList.toggle('on', flash)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const bankIdx = s.ui.bankView ?? Math.floor(keyIndex(s.cur) / BANK)
  const factory = isFactory(s.cur)

  const footMenu = (i: number) => (e: React.MouseEvent) =>
    menuFromEvent(e, [
      { label: '연결 바꾸기…', run: () => setUi({ linking: i }) },
      { label: '이름 쓰기', disabled: !(p.stomps[i]?.length), run: () => setNaming(i) },
      { label: 'LED 색', disabled: true },
      { label: '누르는 동안만 켜기', checked: Boolean(p.momentary[i]), run: () => commit('모멘터리', (q) => ({ ...q, momentary: q.momentary.map((m, k) => (k === i ? !m : m)) })) },
      '-',
      { label: '연결 지우기', disabled: !(p.stomps[i]?.length), run: () => A.linkFoot(i, []) },
    ])
  const [naming, setNaming] = useState<number | null>(null)

  const cells: Cell[] = []
  cells.push({ key: '', big: '뱅크 ▼', small: mode === 'preset' ? factory ? '악기 전환' : '이전 뱅크' : '이전 프리셋', on: false, down: () => A.bankStep(-1) })
  cells.push({ key: '', big: '뱅크 ▲', small: mode === 'preset' ? factory ? '악기 전환' : '다음 뱅크' : '다음 프리셋', on: false, down: () => A.bankStep(1) })
  for (let i = 0; i < 6; i++) {
    if (mode === 'stomp') {
      const c = stompCell(p, i, s.ui.linking)
      let release: (() => void) | undefined
      cells.push({
        ...c,
        hint: String(i + 1),
        down: () => {
          if (s.ui.linking === i) return setUi({ linking: null })
          release = A.pressFoot(i)
        },
        up: () => release?.(),
        menu: footMenu(i),
      })
    } else if (mode === 'scene') {
      const sc = p.scenes[i]
      let before: Record<string, boolean> = {}
      cells.push({
        key: LETTERS[i],
        hint: String(i + 1),
        big: p.sceneNames[i] ?? `장면 ${i + 1}`,
        small: sc && worship ? sceneLabels[i] : sc ? '' : '비어 있음',
        on: p.scene === i,
        color: worship ? ['#8ad5bc', '#94caff', '#ecb66e', '#ffa276', '#ffcb75', '#c3a5f3'][i] : '#eceae4',
        empty: !sc,
        down: () => {
          before = Object.fromEntries(stompsOf(currentPreset(getState())).map((b) => [b.id, b.on]))
          A.loadScene(i)
        },
        long: () => {
          const cur = currentPreset(getState())
          if (stompsOf(cur).some((b) => b.id in before && before[b.id] !== b.on)) {
            const apply = <T extends { id: string; on: boolean }>(b: T) => (b.id in before ? { ...b, on: before[b.id] } : b)
            commit('장면 전 상태', (q) => ({ ...q, pre: q.pre.map(apply), post: q.post.map(apply) }), { silent: true })
          }
          A.pressFoot(i, true)
        },
      })
    } else {
      const key = factory ? bankKey(s.instrument, i) : `u:${bankIdx * BANK + i}`
      const exists = factory ? i < factorySync().length : !isEmptySlot(s, key)
      const pp = presetAt(s, key)
      cells.push({
        key: presetNo(key),
        hint: String(i + 1),
        big: exists ? displayName(pp).replace(/^베이스 · /, '') : '빈 칸',
        small: exists ? (pp.instrument === 'bass' ? '베이스' : pp.instrument === 'keys' ? '건반' : presetNo(key)) : presetNo(key),
        on: key === s.cur,
        color: '#eceae4',
        empty: !exists,
        edited: key in s.edits,
        blink: s.ui.bankView !== null,
        down: () => exists && A.pressFoot(i),
      })
    }
  }
  cells.push({
    key: 'T',
    big: `♩ ${s.metronome.bpm}`,
    small: '길게 누르면 튜너',
    on: false,
    color: '#ff3b30',
    ledRef: tapLed,
    strip: () => setUi({ popover: s.ui.popover === 'metronome' ? null : 'metronome' }),
    down: () => (s.ui.tuner ? A.setTuner(false) : A.tapTempo()),
    long: () => A.setTuner(true),
    menu: (e) => menuFromEvent(e, [{ label: '메트로놈…', run: () => setUi({ popover: 'metronome' }) }, { label: s.metronome.on ? '메트로놈 끄기' : '메트로놈 켜기', run: () => A.setMetronome({ on: !s.metronome.on }) }]),
  })
  cells.push({
    key: '',
    big: MODE_KO[mode],
    small: '모드 바꾸기',
    on: false,
    down: () => A.cycleFootMode(),
    menu: (e) => menuFromEvent(e, (['stomp', 'scene', 'preset'] as FootMode[]).map((m) => ({ label: MODE_KO[m], checked: mode === m, run: () => A.setFootMode(m) }))),
  })

  return (
    <footer id="region-floor" className={`floor${short ? ' short' : ''}${tall ? ' tall' : ''}`} style={{ height: layout.floor }} aria-label="발판">
      <FootGroup cells={cells.slice(0, 2)} short={short} />
      <div className="floor-sep" />
      <FootGroup cells={cells.slice(2, 8)} short={short} naming={naming} onNamed={(i, name) => {
        setNaming(null)
        if (name !== null) commit('발 스위치 이름', (q) => ({ ...q, stompNames: q.stompNames.map((x, k) => (k === i ? name || null : x)) }))
      }} />
      <div className="floor-sep" />
      <FootGroup cells={cells.slice(8)} short={short} />
    </footer>
  )
}

function FootGroup({ cells, short, naming, onNamed }: { cells: Cell[]; short: boolean; naming?: number | null; onNamed?: (i: number, name: string | null) => void }) {
  return (
    <div className="foot-group">
      {cells.map((c, i) => (
        <Foot key={i} c={c} short={short} naming={naming === i} onNamed={(n) => onNamed?.(i, n)} />
      ))}
    </div>
  )
}

function Foot({ c, short, naming, onNamed }: { c: Cell; short: boolean; naming: boolean; onNamed: (n: string | null) => void }) {
  const timer = useRef(0)
  const longDone = useRef(false)
  const press = (e: React.PointerEvent | React.KeyboardEvent) => {
    if (naming || ('pointerId' in e ? e.button !== 0 || !e.isPrimary : e.repeat)) return
    e.preventDefault()
    const pointer = 'pointerId' in e ? e.pointerId : null
    const code = 'code' in e ? e.code : null
    const key = getState().cur
    if (pointer !== null) e.currentTarget.setPointerCapture(pointer)
    longDone.current = false
    c.down()
    if (c.long)
      timer.current = window.setTimeout(() => {
        longDone.current = true
        if (key === getState().cur) c.long?.()
      }, 600)
    const up = (ev: Event) => {
      if (ev instanceof PointerEvent && ev.pointerId !== pointer) return
      if (ev instanceof KeyboardEvent && ev.code !== code) return
      clearTimeout(timer.current)
      window.removeEventListener('keyup', up)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('lostpointercapture', up)
      window.removeEventListener('blur', up)
      if (!longDone.current && key === getState().cur) c.up?.()
    }
    if (pointer === null) window.addEventListener('keyup', up)
    else {
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
      window.addEventListener('lostpointercapture', up)
    }
    window.addEventListener('blur', up)
  }
  const style = c.on && c.color ? ({ '--fc': c.color } as React.CSSProperties) : undefined
  const label = `${c.key ? `${c.key} ` : ''}${c.big}${c.on ? ' 켜짐' : ''}`
  return (
    <div className={`foot${c.on ? ' on' : ''}${c.empty ? ' empty' : ''}`} style={style}>
      <button
        title={c.long ? (c.key === 'T' ? '길게 누르면 튜너' : '길게 누르면 장면 저장') : undefined}
        className={`strip disp${c.blink ? ' blink' : ''}`}
        tabIndex={0}
        aria-label={label}
        aria-pressed={c.on}
        onPointerDown={c.strip ? undefined : press}
        onClick={c.strip}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            if (c.strip) {
              if (!e.repeat) c.strip()
            } else press(e)
          }
        }}
        onContextMenu={c.menu}
      >
        {naming ? (
          <input
            autoFocus
            className="strip-name"
            defaultValue={c.big}
            maxLength={12}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') return
              e.stopPropagation()
              if (e.key === 'Enter') onNamed((e.target as HTMLInputElement).value.trim())
              if (e.key === 'Escape') onNamed(null)
            }}
            onBlur={(e) => onNamed(e.target.value.trim())}
          />
        ) : (
          <span className={`strip-big${c.edited ? ' edited' : ''}`}>{c.big}</span>
        )}
        <span className="strip-small">{c.small}</span>
        {c.hint && <span className="strip-key">{c.hint}</span>}
      </button>
      {!short && (
        <>
          <span ref={c.ledRef} className={`led${c.on ? ' on' : ''}`} style={c.color ? ({ '--led': c.color } as React.CSSProperties) : undefined} />
          <button className="foothead" tabIndex={-1} aria-hidden="true" onPointerDown={press} onContextMenu={c.menu} />
        </>
      )}
    </div>
  )
}
