import { useEffect, useMemo, useRef } from 'react'
import { playingPreset, isEdited, presetAt, savedPreset, selection, setUi, useApp } from '../app/store'
import * as A from '../app/actions'
import { blockParams, gearTitle, pedalNames, valueOf } from '../gear/model'
import { BANK, bankKey, findBlock, isStock, presetNo, slotOf, stompsOf, type Block, type Preset } from '../model/types'
import { inertReason } from '../gear/params'
import { Stage, blockMenu } from './Stage'
import { Sidebar } from './Sidebar'
import { Editor } from './Editor'
import { menuFromEvent } from './ContextMenu'
import { useDrag } from './drag'
import { Pedalboard } from './Pedalboard'
import { Knob } from './Knob'
import { Tuner } from './Tuner'
import { Icon } from './Icon'
import type { Layout } from './App'
import '../styles/play.css'

const sounds = {
  guitar: ['맑은 클린', '점8분 딜레이', '가벼운 크런치', '두꺼운 오버드라이브', '선명한 리드', '긴 잔향의 스웰'],
  bass: ['둥글고 깊은 저음', '부드러운 핑거 톤', '또렷한 8비트', '거친 드라이브', '앞으로 나오는 필인', '공간감 있는 코러스'],
}

function ToneList() {
  const instrument = useApp((s) => s.instrument)
  const cur = useApp((s) => s.cur)
  const list = useRef<HTMLDivElement>(null)
  const { user, edits } = useApp((s) => ({ user: s.user, edits: s.edits }))
  const mine = useMemo(() => {
    const keys = user.flatMap((p, i) => {
      const key = 'u:' + i
      return (edits[key] ?? p)?.instrument === instrument ? [key] : []
    })
    if (!isStock(cur) && !keys.includes(cur)) keys.unshift(cur)
    return keys
  }, [user, edits, instrument, cur])
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [cur])
  return (
    <nav className="tones" aria-label="프리셋" ref={list}>
      <h2>기본 프리셋</h2>
      {Array.from({ length: BANK }, (_, i) => {
        const key = bankKey(instrument, i)
        return <ToneRow key={key} id={key} hint={sounds[instrument][i]} />
      })}
      {mine.length > 0 && (
        <>
          <h2>내 프리셋</h2>
          {mine.map((k) => (
            <ToneRow key={k} id={k} />
          ))}
        </>
      )}
    </nav>
  )
}

function ToneRow({ id, hint }: { id: string; hint?: string }) {
  const preset = useApp((s) => presetAt(s, id))
  const selected = useApp((s) => s.cur === id)
  const changed = useApp((s) => isEdited(s, id))
  return (
    <button
      className="tone-row"
      aria-current={selected}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const rows = Array.from(e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('.tone-row'))
        const index = rows.indexOf(e.currentTarget)
        const row = rows[(index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]
        row.focus()
        row.click()
      }}
      onClick={() => void A.loadPreset(id)}
    >
      <span className="tone-number">{presetNo(id)}</span>
      <span className="tone-info">
        <strong>{preset.name}</strong>
        {hint && <small>{hint}</small>}
      </span>
      {changed && <i aria-label="수정됨" />}
    </button>
  )
}

function inspect(b: Block) {
  A.select(b.id)
  setUi({ details: true, popover: null })
}

function SceneKeys({ p }: { p: Preset }) {
  const i = p.scene
  const scene = i == null ? null : p.scenes[i]
  const match = scene && stompsOf(p).every((b) => !(b.id in scene) || b.on === scene[b.id])
  if (!p.scenes.some(Boolean)) return null
  return (
    <section className="scene-keys" aria-label="연주 장면">
      <h2>장면{!match && <small>직접 설정</small>}</h2>
      <div>
        {p.scenes.map((sc, n) => (
          <button
            key={n}
            disabled={!sc}
            data-index={n}
            aria-pressed={!!match && i === n}
            aria-keyshortcuts={String(n + 1)}
            onClick={() => A.loadScene(n)}
          >
            <span>{n + 1}</span>
            <strong>{sc ? p.sceneNames[n] || '장면 ' + (n + 1) : '비어 있음'}</strong>
          </button>
        ))}
      </div>
    </section>
  )
}

function Dial({ block, role, label, size }: { block: Block; role: string; label: string; size: number }) {
  const { roles, defs } = blockParams(block)
  const def =
    defs.find((d) => d.id === role) ??
    defs.find((d) => roles[d.id] === role) ??
    defs.find((d) => d.id === (role === 'gain' ? 'x_input' : 'x_' + role))
  if (!def || def.options || def.kind === 'switch') return null
  return (
    <Knob
      def={{ ...def, label }}
      size={size}
      name={block.caption ?? gearTitle(block).name}
      value={valueOf(block, def)}
      onChange={(v, g) => A.setParam(block.id, def.id, v, g)}
    />
  )
}

const pedalControls: Record<string, string[]> = {
  'boss-bd2': ['gain', 'tone', 'level'],
  'boss-ge7': ['band_200', 'band_800', 'band_3200', 'level'],
  'boss-geb7': ['band_120', 'band_800', 'band_4500', 'level'],
  'boss-ce2w': ['rate', 'depth'],
  'boss-ceb3': ['rate', 'depth'],
  'boss-dd8': ['level', 'feedback', 'time'],
  'boss-rv6': ['level', 'tone', 'time'],
  'strymon-bigsky': ['mix', 'decay', 'tone', 'mod'],
  'mxr-m87': ['input', 'attack', 'release', 'output'],
  'darkglass-microtubes-b7k': ['drive', 'blend', 'level'],
}
const labels: Record<string, string> = {
  gain: '게인',
  tone: '톤',
  level: '레벨',
  mix: '믹스',
  decay: '잔향',
  mod: '모듈레이션',
  rate: '속도',
  depth: '깊이',
  feedback: '반복',
  time: '시간',
  drive: '드라이브',
  blend: '혼합',
  input: '입력',
  output: '출력',
  attack: '어택',
  release: '릴리즈',
  band_120: '120 Hz',
  band_200: '200 Hz',
  band_800: '800 Hz',
  band_3200: '3.2 kHz',
  band_4500: '4.5 kHz',
}

function PedalDials({ b, size, bpm }: { b: Block; size: number; bpm: number }) {
  const { defs, roles } = blockParams(b)
  const ids =
    pedalControls[b.gear] ??
    defs
      .filter((d) => !d.options && d.kind !== 'switch' && d.kind !== 'button' && !inertReason(d.id, roles[d.id] ?? d.id, d.options))
      .slice(0, 4)
      .map((d) => d.id)
  return (
    <div className="pedal-settings">
      <div className="play-dials">
        {!ids.length && (
          <button className="btn" onClick={() => inspect(b)}>
            세부 설정
          </button>
        )}
        {ids.map((id) =>
          id === 'time' && b.gear === 'boss-dd8' && b.beat && b.values.mode === 2 ? (
            <button key={id} className="beat-sync" data-tip="딜레이 켜고 박자 전환 · 4분 → 점8분 → 8분" onClick={() => A.cycleDelay(b.id)}>
              {b.beat === 1 ? '4분' : b.beat === 0.75 ? '점8분' : '8분'}
              <small>{Math.round((60000 * b.beat) / bpm)} ms</small>
            </button>
          ) : (
            <Dial key={id} block={b} role={id} label={labels[id] ?? defs.find((d) => d.id === id)?.label ?? id} size={size} />
          ),
        )}
      </div>
    </div>
  )
}

export function Play({ layout }: { layout: Layout }) {
  const p = useApp(playingPreset)
  const sel = useApp(selection)
  const sidebar = useApp(s => s.ui.sidebar)
  const details = useApp(s => s.ui.details) || sel.length > 1
  const tuner = useApp(s => s.ui.tuner)
  const { amp } = p
  const device = findBlock(p, sel[0]) ?? amp
  const zone = slotOf(p, device.id) ?? 'amp'
  const eq = p.post.find(b => b.caption === 'MAIN EQ' && (b.gear === 'boss-ge7' || b.gear === 'boss-geb7'))
  const eqBlock = eq?.on ? eq : amp
  const bands = eq?.on
    ? eq.gear === 'boss-geb7' ? ['band_120', 'band_800', 'band_4500'] : ['band_200', 'band_800', 'band_3200']
    : ['bass', 'mid', 'treble']
  const size = Math.min(52, Math.max(34, Math.round(layout.playH * 0.06)))
  const top = details ? layout.editH : size + 60
  const blocks = stompsOf(p).filter(b => b !== eq)
  const title = gearTitle(device)
  const label = zone === 'amp' ? '앰프' : zone === 'cab' ? '캐비닛' : pedalNames[device.caption ?? device.gear] ?? device.caption ?? title.subKo
  const canRestore = useApp(s => isEdited(s, s.cur) && !!savedPreset(s, s.cur))
  // A slot pick closes the library immediately. The second click of a double
  // click can land on a completely different preset at the same coordinates.
  const lastPick = useRef<{ x: number; y: number; at: number } | null>(null)
  const guardPick = (e: React.MouseEvent) => {
    if (e.button !== 0 || (e.type === 'click' && !e.detail)) return
    const hit = e.target as Element
    if (sidebar && e.type === 'click' && hit.closest('[data-gear]') && !hit.closest('.fav-btn')) {
      lastPick.current = { x: e.clientX, y: e.clientY, at: e.timeStamp }
      return
    }
    const pick = lastPick.current
    if (!pick || sidebar) return
    if (e.timeStamp - pick.at > 450 || Math.hypot(e.clientX - pick.x, e.clientY - pick.y) > 6) {
      lastPick.current = null
      return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <main className="play" aria-label="페달보드와 장비" onPointerDownCapture={guardPick} onClickCapture={guardPick}
      style={{ height: layout.playH, gridTemplateColumns: layout.side + 'px minmax(0, 1fr)' }}>
      {sidebar ? <Sidebar layout={layout} /> : (
        <aside id="region-side" className="play-library">
          <ToneList />
          <SceneKeys p={p} />
        </aside>
      )}
      <div className="console" data-compact={layout.mainW < 850} data-narrow={layout.mainW < 970}>
        <Stage height={layout.stageH} />
        {details ? <Editor layout={layout} /> : (
          <section id="region-editor" className="amp-bay" style={{ height: top }} aria-label="음색 조절"
            data-block={device.id} data-slot={zone} data-drop={'block:' + device.id}>
            <div className="desk-device">
              <button className="power" role="switch" aria-checked={device.on} aria-label={title.name + ' 전원'}
                data-tip="켜기/끄기" data-key="B" onClick={() => A.toggleBlocks([device.id])}>
                <Icon name="power" size={18} />
              </button>
              <div className="desk-title">
                <span className="amp-label">{label}{!device.on && ' · 꺼짐'}</span>
                <button className="amp-name" onClick={() => inspect(device)} data-tip={title.brand + ' ' + title.name + ' · 상세 조절'}>
                  <span>{title.name}</span>
                  <Icon name="next" size={12} />
                </button>
              </div>
            </div>
            {zone === 'amp' ? (
              <div className="play-dials" key={amp.id}>
                <Dial block={amp} role="gain" label="게인" size={size} />
                {bands.map((role, i) => <Dial key={role} block={eqBlock} role={role} label={['저음', '중음', '고음'][i]} size={size} />)}
              </div>
            ) : <PedalDials key={device.id} b={device} bpm={p.tempo} size={size} />}
            <div className="desk-actions">
              <button className="btn quick-detail" onClick={() => inspect(device)} aria-label="상세 조절" data-tip="사진 · 정밀 조절">
                <Icon name="tune" /><span>상세 조절</span>
              </button>
              <button className="btn replace-gear" data-key="R" data-tip="장비 바꾸기" aria-label="장비 바꾸기"
                onClick={() => A.openSlot({ kind: 'replace', id: device.id })}>
                <Icon name="swap" /><span>바꾸기</span>
              </button>
              <button className="btn icon ghost" aria-label="장비 더 보기" onClick={e => menuFromEvent(e, blockMenu(device, zone))}>
                <Icon name="more" />
              </button>
            </div>
          </section>
        )}
        <Pedalboard key={p.id} blocks={blocks} width={layout.mainW} height={layout.playH - top - layout.stageH} />
        <BoardCorner canRestore={canRestore} />
        {tuner && <Tuner />}
      </div>
    </main>
  )
}

function BoardCorner({ canRestore }: { canRestore: boolean }) {
  const drag = useDrag()
  if (drag?.payload.kind === 'block') return (
    <div className="board-corner remove-target" data-remove data-active={drag.target?.kind === 'remove'}>
      <Icon name="close" />빼기
    </div>
  )
  if (!canRestore) return null
  return (
    <button className="board-corner restore-tone" onClick={() => A.revertPreset()} data-tip="이 프리셋의 변경을 모두 되돌리기">
      <Icon name="undo" />원래대로
    </button>
  )
}
