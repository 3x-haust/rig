import { useEffect, useRef } from 'react'
import * as A from '../app/actions'
import { currentPreset, getState, setUi, useApp } from '../app/store'
import { frame } from '../engine/frames'
import { call } from '../engine/bridge'
import { isMac } from '../platform'
import { Icon } from './Icon'
import { MetronomePopover } from './Metronome'

const MODE_KO = { stomp: '스톰프', scene: '장면', preset: '프리셋' } as const

export function UtilityBar() {
  const tuner = useApp((s) => s.ui.tuner)
  const floor = useApp((s) => s.ui.floor)
  const popover = useApp((s) => s.ui.popover)
  const bpm = useApp((s) => s.metronome.bpm)
  const metroOn = useApp((s) => s.metronome.on)
  const mode = useApp((s) => s.footMode)
  const matched = useApp(s => !!currentPreset(s).referenceTone)
  const beat = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!metroOn) {
      beat.current?.classList.remove('on')
      return
    }
    let raf = 0
    let last: number | null = null
    let at = performance.now()
    const loop = () => {
      raf = requestAnimationFrame(loop)
      if (document.hidden) return
      const st = getState()
      const now = performance.now()
      const b = frame.current.beat
      let flash: boolean
      if (b !== null) {
        if (b !== last) {
          last = b
          at = now
        }
        flash = now - at < 100
      } else flash = (now - at) % (60000 / (st.metronome.bpm || 120)) < 90
      beat.current?.classList.toggle('on', flash)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [metroOn])

  return (
    <footer id="region-util" className="util" aria-label="도구 막대">
      <button className="ub" aria-pressed={tuner} data-tip="튜너" data-key="T 길게" onClick={() => A.setTuner(!tuner)}>
        <Icon name="fork" size={14} />
        튜너
      </button>
      <span className="ub-sep" />
      <div className="ub-metro">
        <button className="ub" data-tip="눌러서 템포 맞추기" data-key="T" onClick={() => A.tapTempo()}>
          <span ref={beat} className="ub-beat" aria-hidden="true" />
          탭
        </button>
        <button className="ub num ub-bpm" aria-haspopup="dialog" aria-expanded={popover === 'metronome'} data-tip="템포 · 메트로놈 설정" data-key="M" onClick={() => setUi({ popover: popover === 'metronome' ? null : 'metronome' })}>
          {bpm} BPM
        </button>
        <button className="ub" aria-pressed={metroOn} aria-label={metroOn ? '메트로놈 멈추기' : '메트로놈 틀기'} data-tip="메트로놈" data-key="Space" onClick={() => A.setMetronome({ on: !metroOn })}>
          메트로놈
          <Icon name={metroOn ? 'stop' : 'play'} size={12} fill />
        </button>
        {popover === 'metronome' && <MetronomePopover />}
      </div>
      <span className="ub-sep" />
      <button className="ub" aria-pressed={floor} data-tip={floor ? '발판 숨기기' : '발판 보기'} data-key="F" onClick={() => setUi({ floor: !floor, linking: null })}>
        <Icon name="pedal" />발판
        {floor && <span className="ub-dim">{MODE_KO[mode]}</span>}
      </button>
      <DelaySync />
      <div className="ub-fill" />
      <div className="tools">
        <button className="ub" data-tip="악기 분리 · 연습실" onClick={() => setUi({ sheet: { kind: 'practice' }, popover: null })}>
          <Icon name="wave" />연습실
        </button>
        <button className="ub" data-matched={matched} data-tip={matched ? '레퍼런스 EQ 적용 중 · 톤 맞추기' : '유튜브 링크나 음원으로 톤 맞추기'} onClick={() => setUi({ sheet: { kind: 'referenceTone' }, popover: null })}>
          <Icon name="tune" />톤 맞추기
        </button>
      </div>
      <button className="ub" onClick={() => setUi({ sheet: { kind: 'shortcuts' }, popover: null })}>
        <Icon name="keys" />단축키
      </button>
      <button className="ub" data-tip="오디오 · MIDI · 라이브러리" data-key={isMac ? '⌘,' : 'Ctrl+,'} onClick={() => void call('open_window', { kind: 'settings', tab: 'audio' })}>
        <Icon name="settings" />설정
      </button>
    </footer>
  )
}

function DelaySync() {
  const preset = useApp(currentPreset)
  const delay = preset.post.find(b => b.gear === 'boss-dd8' && b.sound?.type === 'circuit')
  if (!delay) return null
  return <>
    <span className="ub-sep" />
    <button className="ub delay-sync num" data-tip="DD-8 켜고 박자 전환 · 4분 → 점8분 → 8분" onClick={() => A.cycleDelay(delay.id)}>
      {delay.beat && delay.values.mode === 2 ? (delay.beat === 1 ? '4분' : delay.beat === 0.75 ? '점8분' : '8분') + ' · ' + Math.round(60000 * delay.beat / preset.tempo) + ' ms' : '템포 연결'}{!delay.on && ' 꺼짐'}
    </button>
  </>
}
