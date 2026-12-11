import { useEffect, useRef, useState } from 'react'
import * as A from '../app/actions'
import { call } from '../engine/bridge'
import { currentPreset, displayName, isEdited, isEmptySlot, presetAt, setUi, useApp } from '../app/store'
import { presetNo } from '../model/types'
import { isMac } from '../platform'
import { Icon } from './Icon'
import { Knob } from './Knob'
import { Meters, StatusDisplay } from './Meters'
import type { ParamDef } from '../gear/types'

const MASTER: ParamDef = { id: 'master', label: '마스터', min: -60, max: 6, default: 0, step: 0.1, unit: 'dB' }

export function TopBar({ narrow }: { narrow: boolean }) {
  const cur = useApp((s) => s.cur)
  const p = useApp((s) => currentPreset(s))
  const edited = useApp((s) => isEdited(s, s.cur))
  const fav = useApp((s) => s.favPresets.includes(s.cur))
  const instrument = useApp((s) => s.instrument)
  const sidebar = useApp((s) => s.ui.sidebar)
  const master = useApp((s) => s.settings.masterDb)
  const noInput = useApp((s) => s.settings.audio.noInput || s.engine.status?.config?.input === null)
  const popover = useApp((s) => s.ui.popover)
  const tool = useApp((s) => s.ui.sheet?.kind)
  const [renaming, setRenaming] = useState(false)

  return (
    <header id="region-top" className="topbar" data-tauri-drag-region>
      <button className="btn icon ghost" aria-label="사이드바" aria-pressed={sidebar} data-tip="사이드바" data-key={isMac ? '⌃⌘S' : 'Ctrl+B'} onClick={() => setUi({ sidebar: !sidebar })}>
        <Icon name="sidebar" />
      </button>
      <div className="pair">
        <button className="btn icon step" aria-label="이전 프리셋" data-tip="이전 프리셋" data-key={isMac ? '⌘↑' : 'Ctrl+↑'} onClick={() => A.stepPreset(-1)}>
          <Icon name="prev" fill />
        </button>
        <button className="btn icon step" aria-label="다음 프리셋" data-tip="다음 프리셋" data-key={isMac ? '⌘↓' : 'Ctrl+↓'} onClick={() => A.stepPreset(1)}>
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
            <span className="preset-name">{displayName(p)}</span>
            {edited && <span className="edited-dot" aria-hidden="true" />}
            <Icon name="down" className="preset-caret" />
          </button>
        )}
        {popover === 'presets' && <PresetPopover />}
      </div>
      <button className={`btn icon ghost star${fav ? ' on' : ''}`} aria-label="즐겨찾기" aria-pressed={fav} data-tip="즐겨찾기" onClick={() => A.toggleFavPreset()}>
        <Icon name="star" fill={fav} />
      </button>
      <div className="drag-space" data-tauri-drag-region />
      <div className="tools">
        <button className="btn ghost" aria-pressed={tool === 'practice'} data-tip="악기 분리 · 연습실" onClick={() => setUi({ sheet: tool === 'practice' ? null : { kind: 'practice' }, popover: null })}>
          연습실
        </button>
        <button className="btn ghost" aria-pressed={tool === 'referenceTone'} data-tip="레퍼런스 톤 맞추기" onClick={() => setUi({ sheet: tool === 'referenceTone' ? null : { kind: 'referenceTone' }, popover: null })}>
          톤 맞추기
        </button>
      </div>
      <div className="seg inst" role="radiogroup" aria-label="악기">
        <button role="radio" aria-checked={instrument === 'guitar'} onClick={() => A.setInstrument('guitar')}>
          기타
        </button>
        <button role="radio" aria-checked={instrument === 'bass'} onClick={() => A.setInstrument('bass')}>
          베이스
        </button>
      </div>
      <Meters noInput={noInput} width={narrow ? 56 : 104} />
      <Knob className="master" def={MASTER} value={master} onChange={(v) => A.setMaster(v)} name="마스터" size={26} showLabel={false} showValue={false} tip="마스터" />
      <StatusDisplay onOpen={() => void call('open_window', { kind: 'settings', tab: 'audio' })} />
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
  const cur = useApp((s) => s.cur)
  const s = useApp((x) => x)
  const ref = useRef<HTMLDivElement>(null)
  const keys = A.presetKeys()
  const i = Math.max(0, keys.indexOf(cur))
  const around = keys.slice(Math.max(0, i - 6), i + 12)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    const down = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.preset-disp')) setUi({ popover: null })
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [])
  return (
    <div ref={ref} className="popover preset-pop" role="listbox" aria-label="프리셋">
      {around.map((k) => (
        <button
          key={k}
          role="option"
          aria-selected={k === cur}
          className={`pp-row${k === cur ? ' cur' : ''}`}
          onClick={() => {
            void A.loadPreset(k)
            setUi({ popover: null })
          }}
          onKeyDown={(e) => {
            const els = [...(ref.current?.querySelectorAll<HTMLElement>('.pp-row') ?? [])]
            const at = els.indexOf(e.currentTarget)
            if (e.key === 'ArrowDown') els[at + 1]?.focus()
            else if (e.key === 'ArrowUp') els[at - 1]?.focus()
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <span className={`num${isEdited(s, k) ? ' edited' : ''}`}>{presetNo(k)}</span>
          <span className={isEmptySlot(s, k) ? 'faint' : ''}>{isEmptySlot(s, k) ? '빈 칸' : displayName(presetAt(s, k))}</span>
        </button>
      ))}
      <div className="pp-foot">
        <button
          className="btn small ghost"
          onClick={() => {
            setUi({ popover: null, sidebar: true, sideTab: 'presets' })
          }}
        >
          모든 프리셋 보기
        </button>
      </div>
    </div>
  )
}
