import { useState } from 'react'
import * as A from '../app/actions'
import { currentPreset, isEdited, setUi, useApp } from '../app/store'
import { isFactory, presetNo } from '../model/types'
import { isMac } from '../platform'
import { Icon } from './Icon'
import { Knob } from './Knob'
import { InputStatus } from './Meters'
import { PresetName } from './PresetName'
import type { ParamDef } from '../gear/types'

const MASTER: ParamDef = { id: 'master', label: '마스터', min: -60, max: 6, default: 0, step: 0.1, unit: 'dB' }

export function TopBar({ inset }: { inset: number }) {
  const cur = useApp((s) => s.cur)
  const p = useApp((s) => currentPreset(s))
  const edited = useApp((s) => isEdited(s, s.cur))
  const master = useApp((s) => s.settings.masterDb)
  const settings = useApp(s => s.ui.sheet?.kind === 'settings')
  const presets = useApp(s => s.ui.sideTab === 'presets')
  const [renaming, setRenaming] = useState<string | null>(null)

  return (
    <header id="region-top" className="topbar" data-tauri-drag-region>
      <div className="top-side" data-tauri-drag-region style={presets && inset ? { paddingLeft: `calc(${inset + 16}px - var(--top-pad))` } : undefined}>
        <InputStatus />
      </div>
      <div className="preset-disp" data-focus-first>
        {renaming === cur && !isFactory(cur) ? (
          <PresetName presetKey={cur} name={p.name} onClose={() => setRenaming(null)} />
        ) : (
          <button
            className="preset-btn"
            aria-label={`프리셋 ${presetNo(cur)} ${p.name}${edited ? ' 편집됨' : ''}`}
            data-tip={edited ? '저장하지 않은 변경이 있어요' : '프리셋 찾기'}
            onClick={e => {
              if (e.detail <= 1) A.focusSearch('presets')
            }}
            onDoubleClick={() => {
              if (isFactory(cur)) return
              setUi({ popover: null })
              setRenaming(cur)
            }}
          >
            <span className="preset-no num" data-edited={edited}>{presetNo(cur)}</span>
            <span className="preset-name">{p.name}</span>
          </button>
        )}
      </div>
      <div className="top-side end" data-tauri-drag-region>
        <Knob className="master" def={MASTER} value={master} onChange={(v) => A.setMaster(v)} name="마스터" size={28} showLabel={false} showValue={false} midi="master" tip={`전체 음량 · ${master.toFixed(1)} dB`} />
        <button className="top-text" data-edited={edited} data-tip={isFactory(cur) ? '내 프리셋에 복사해서 저장' : '프리셋 저장'} data-key={isMac ? '⌘S' : 'Ctrl+S'} onClick={A.savePreset}>저장</button>
        <button className="btn icon ghost" aria-label="설정" aria-pressed={settings} data-tip="설정" data-key={isMac ? '⌘,' : 'Ctrl+,'} onClick={() => settings ? A.showBoard() : setUi({ sheet: { kind: 'settings' }, popover: null })}><Icon name="gear" size={18} /></button>
      </div>
    </header>
  )
}
