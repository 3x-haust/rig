import { useRef } from 'react'
import { playingPreset, isEdited, savedPreset, selection, setUi, useApp } from '../app/store'
import * as A from '../app/actions'
import { blockParams, gearTitle, pedalNames, valueOf } from '../gear/model'
import { findBlock, slotOf, stompsOf, type Block } from '../model/types'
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

function inspect(b: Block) {
  A.select(b.id)
  setUi({ details: true, popover: null })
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
  const pickingSlot = useApp(s => s.ui.slot !== null)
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
  // Inserting a pedal can uncover another gear row or a preset under the
  // pointer. The second half of a double click still belongs to the first one.
  const lastPick = useRef<{ x: number; y: number; at: number } | null>(null)
  const guardPick = (e: React.MouseEvent) => {
    if (e.button !== 0 || (e.type === 'click' && !e.detail)) return
    const hit = e.target as Element
    const pick = lastPick.current
    if (pick && e.timeStamp - pick.at <= 450 && Math.hypot(e.clientX - pick.x, e.clientY - pick.y) <= 6) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    lastPick.current = pickingSlot && e.type === 'click' && hit.closest('[data-gear]') && !hit.closest('.fav-btn')
      ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null
  }
  return (
    <main className="play" aria-label="페달보드와 장비" onPointerDownCapture={guardPick} onClickCapture={guardPick}
      onPointerLeave={() => { lastPick.current = null }}
      style={{ height: layout.playH, gridTemplateColumns: sidebar ? layout.side + 'px minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
      {sidebar && <Sidebar layout={layout} />}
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
