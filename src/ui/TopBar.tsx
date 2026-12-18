import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import * as A from '../app/actions'
import { currentPreset, displayName, isEdited, setUi, useApp } from '../app/store'
import { historyLabels, historyVersion, onHistory } from '../app/edit'
import { isStock, presetNo } from '../model/types'
import { isMac } from '../platform'
import { Icon } from './Icon'
import { Knob } from './Knob'
import { Meters } from './Meters'
import { PresetBrowser } from './Sidebar'
import type { ParamDef } from '../gear/types'

const MASTER: ParamDef = { id: 'master', label: '마스터', min: -60, max: 6, default: 0, step: 0.1, unit: 'dB' }

export function TopBar({ narrow }: { narrow: boolean }) {
  const cur = useApp((s) => s.cur)
  const p = useApp((s) => currentPreset(s))
  const edited = useApp((s) => isEdited(s, s.cur))
  const fav = useApp((s) => s.favPresets.includes(s.cur))
  const instrument = useApp((s) => s.instrument)
  const gearOpen = useApp((s) => s.ui.sidebar && s.ui.sideTab === 'gear')
  const master = useApp((s) => s.settings.masterDb)
  const noInput = useApp((s) => s.settings.audio.noInput || s.engine.status?.config?.input === null)
  const popover = useApp((s) => s.ui.popover)
  const tool = useApp(s => s.ui.sheet?.kind === 'practice' || s.ui.sheet?.kind === 'referenceTone')
  useSyncExternalStore(onHistory, historyVersion)
  const history = historyLabels()
  const [renaming, setRenaming] = useState(false)

  return (
    <header id="region-top" className="topbar playing" data-tauri-drag-region>
      <span className="rig-logo" data-tauri-drag-region>RIG</span>
      <div className="seg inst" role="radiogroup" aria-label="악기">
        <button role="radio" aria-checked={instrument === 'guitar'} onClick={() => A.setInstrument('guitar')}>
          기타
        </button>
        <button role="radio" aria-checked={instrument === 'bass'} onClick={() => A.setInstrument('bass')}>
          베이스
        </button>
      </div>
      <div className="drag-space" data-tauri-drag-region />
      <div className="preset-picker">
      <div className="pair">
        <button className="btn icon step" aria-label="이전 프리셋" data-tip="이전 프리셋" data-key={tool ? (isMac ? '⌘↑' : 'Ctrl+↑') : '←'} onClick={() => A.stepPreset(-1)}>
          <Icon name="prev" fill />
        </button>
        <button className="btn icon step" aria-label="다음 프리셋" data-tip="다음 프리셋" data-key={tool ? (isMac ? '⌘↓' : 'Ctrl+↓') : '→'} onClick={() => A.stepPreset(1)}>
          <Icon name="next" fill />
        </button>
      </div>
      <div className="preset-disp disp" data-focus-first>
        {renaming ? (
          <RenameField
            initial={p.name}
            onDone={(name) => {
              setRenaming(false)
              if (name) A.renamePreset(cur, name)
            }}
          />
        ) : (
          <button
            className="preset-btn"
            aria-haspopup="listbox"
            aria-expanded={popover === 'presets'}
            aria-label={`프리셋 ${presetNo(cur)} ${displayName(p)}${edited ? ' 편집됨' : ''}`}
            onClick={() => setUi({ popover: popover === 'presets' ? null : 'presets' })}
            onDoubleClick={(e) => {
              e.preventDefault()
              setUi({ popover: null })
              setRenaming(true)
            }}
          >
            <span className={`preset-no num${edited ? ' edited' : ''}`}>{presetNo(cur)}</span>
            <span className="preset-name">{isStock(cur) ? p.name : displayName(p)}</span>
            {edited && <span className="edited-dot" aria-hidden="true" />}
            <Icon name="down" className="preset-caret" />
          </button>
        )}
        {popover === 'presets' && <PresetPopover />}
      </div>
      </div>
      {!tool && <button className={`btn icon ghost star${fav ? ' on' : ''}`} aria-label="즐겨찾기" aria-pressed={fav} data-tip="즐겨찾기" onClick={() => A.toggleFavPreset()}>
        <Icon name="star" fill={fav} />
      </button>}
      <button className={`btn save${edited ? ' primary' : ' ghost'}`} aria-label="프리셋 저장" data-tip="프리셋 저장" data-key={isMac ? '⌘S' : 'Ctrl+S'} onClick={A.savePreset}>
        <Icon name="save" /><span>저장</span>
      </button>
      <div className="pair history">
        <button className="btn ghost icon" aria-label="실행 취소" data-tip={history.undo ? `실행 취소 · ${history.undo}` : '실행 취소'} data-key={isMac ? '⌘Z' : 'Ctrl+Z'} disabled={!history.undo} onClick={A.undo}><Icon name="undo" /></button>
        <button className="btn ghost icon" aria-label="다시 실행" data-tip={history.redo ? `다시 실행 · ${history.redo}` : '다시 실행'} data-key={isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z'} disabled={!history.redo} onClick={A.redo}><Icon name="redo" /></button>
      </div>
      <div className="drag-space" data-tauri-drag-region />
      <Meters noInput={noInput} width={narrow ? 56 : 104} />
      <Knob className="master" def={MASTER} value={master} onChange={(v) => A.setMaster(v)} name="마스터" size={34} showLabel={false} showValue={false} tip={`마스터 · ${master.toFixed(1)} dB`} />
      {tool ? (
        <button className="btn board-back" onClick={() => setUi({ sheet: null, popover: null })}>
          <Icon name="prev" />보드로
        </button>
      ) : (
        <button className="btn gear-toggle" aria-expanded={gearOpen} data-tip="장비를 누르거나 보드로 끌어 놓기" data-key={isMac ? '⌘2' : 'Ctrl+2'}
          onClick={() => gearOpen ? A.closeSidebar() : A.openSlot(null)}>
          <Icon name={gearOpen ? 'close' : 'plus'} />{gearOpen ? '장비 닫기' : '장비 추가'}
        </button>
      )}
    </header>
  )
}

function RenameField({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [v, setV] = useState(initial)
  useEffect(() => ref.current?.select(), [])
  return (
    <input
      ref={ref}
      className="preset-rename"
      value={v}
      maxLength={32}
      aria-label="프리셋 이름"
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') onDone(v.trim() || null)
        if (e.key === 'Escape') onDone(null)
      }}
      onBlur={() => onDone(v.trim() && v.trim() !== initial ? v.trim() : null)}
    />
  )
}

function PresetPopover() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    requestAnimationFrame(() => (ref.current?.querySelector<HTMLElement>('.pb-row[aria-selected="true"]') ?? ref.current?.querySelector<HTMLElement>('input'))?.scrollIntoView({ block: 'center' }))
    ref.current?.querySelector<HTMLInputElement>('input')?.focus()
    const down = (e: PointerEvent) => {
      const t = e.target as Element
      if (!t.closest('.preset-disp') && !t.closest('.cmenu')) setUi({ popover: null })
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [])
  return (
    <div ref={ref} className="popover preset-pop full" role="dialog" aria-label="프리셋">
      <PresetBrowser />
    </div>
  )
}
