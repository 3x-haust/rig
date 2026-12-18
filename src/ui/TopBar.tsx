import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import * as A from '../app/actions'
import { currentPreset, isEdited, setUi, useApp } from '../app/store'
import { presetRows, presetTitle } from '../app/presets'
import { historyLabels, historyVersion, onHistory } from '../app/edit'
import { isFactory, presetNo } from '../model/types'
import { isMac } from '../platform'
import { Icon } from './Icon'
import { Knob } from './Knob'
import { Meters } from './Meters'
import { PresetBrowser } from './Sidebar'
import { PresetName } from './PresetName'
import type { ParamDef } from '../gear/types'

const MASTER: ParamDef = { id: 'master', label: '마스터', min: -60, max: 6, default: 0, step: 0.1, unit: 'dB' }

export function TopBar({ narrow }: { narrow: boolean }) {
  const cur = useApp((s) => s.cur)
  const p = useApp((s) => currentPreset(s))
  const title = presetTitle(cur, p)
  const canStep = useApp(s => (!s.ui.presetSearch && s.ui.presetFilter === 'all')
    || presetRows(s).some(row => row.key !== s.cur))
  const edited = useApp((s) => isEdited(s, s.cur))
  const instrument = useApp((s) => s.instrument)
  const sidebar = useApp(s => s.ui.sidebar)
  const tab = useApp(s => s.ui.sideTab)
  const master = useApp((s) => s.settings.masterDb)
  const noInput = useApp((s) => s.settings.audio.noInput || s.engine.status?.config?.input === null)
  const popover = useApp((s) => s.ui.popover)
  const tool = useApp(s => s.ui.sheet?.kind === 'practice' || s.ui.sheet?.kind === 'referenceTone')
  useSyncExternalStore(onHistory, historyVersion)
  const history = historyLabels()
  const [renaming, setRenaming] = useState<string | null>(null)

  return (
    <header id="region-top" className="topbar playing" data-tauri-drag-region>
      <span className="rig-logo" data-tauri-drag-region>RIG</span>
      {!tool && <button className="btn icon ghost pane-toggle" aria-expanded={sidebar}
        aria-label={sidebar ? '목록 접기' : '목록 펼치기'} data-tip={sidebar ? '목록 접기' : '목록 펼치기'}
        data-key={isMac ? '⌃⌘S' : 'Ctrl+B'} onClick={() => sidebar ? A.closeSidebar() : setUi({ sidebar: true })}>
        <Icon name="sidebar" size={17} />
      </button>}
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
        <button className="btn icon step" disabled={!canStep} aria-label="이전 프리셋" data-tip="이전 프리셋" data-key={tool ? (isMac ? '⌘↑' : 'Ctrl+↑') : '←'} onClick={() => A.stepPreset(-1)}>
          <Icon name="prev" fill />
        </button>
        <button className="btn icon step" disabled={!canStep} aria-label="다음 프리셋" data-tip="다음 프리셋" data-key={tool ? (isMac ? '⌘↓' : 'Ctrl+↓') : '→'} onClick={() => A.stepPreset(1)}>
          <Icon name="next" fill />
        </button>
      </div>
      <div className="preset-disp disp" data-focus-first>
        {renaming === cur && !isFactory(cur) ? (
          <PresetName presetKey={cur} name={p.name} onClose={() => setRenaming(null)} />
        ) : (
          <button
            className="preset-btn"
            aria-haspopup={tool ? 'dialog' : undefined}
            aria-expanded={tool ? popover === 'presets' : sidebar && tab === 'presets'}
            aria-label={`프리셋 ${presetNo(cur)} ${title}${edited ? ' 편집됨' : ''}`}
            data-tip="프리셋 찾기"
            onClick={e => {
              if (e.detail > 1) return
              if (tool) setUi({ popover: popover === 'presets' ? null : 'presets' })
              else A.focusSearch('presets')
            }}
            onDoubleClick={() => {
              if (isFactory(cur)) return
              setUi({ popover: null })
              setRenaming(cur)
            }}
          >
            <span className={`preset-no num${edited ? ' edited' : ''}`}>{presetNo(cur)}</span>
            <span className="preset-name">{title}</span>
            {edited && <span className="edited-dot" aria-hidden="true" />}
            {tool && <Icon name="down" className="preset-caret" />}
          </button>
        )}
        {tool && popover === 'presets' && <PresetPopover />}
      </div>
      </div>
      <button className={`btn save${edited ? ' primary' : ' ghost'}`} aria-label="프리셋 저장" data-tip={isFactory(cur) ? '내 프리셋에 복사해서 저장' : '프리셋 저장'} data-key={isMac ? '⌘S' : 'Ctrl+S'} onClick={A.savePreset}>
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
        <button className="btn match-tone" data-matched={!!p.referenceTone}
          data-tip={p.referenceTone ? '레퍼런스 EQ 적용 중 · 톤 맞추기' : '유튜브 링크나 음원으로 톤 맞추기'}
          data-key={isMac ? '⌘V' : 'Ctrl+V'} onClick={() => setUi({ sheet: { kind: 'referenceTone' }, popover: null })}>
          <Icon name="tune" />톤 맞추기
        </button>
      )}
    </header>
  )
}

function PresetPopover() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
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
      <PresetBrowser popup />
    </div>
  )
}
