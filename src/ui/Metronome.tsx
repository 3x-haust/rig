import { useEffect, useRef } from 'react'
import * as A from '../app/actions'
import { setUi, useApp } from '../app/store'
import type { MetronomeSettings } from '../engine/contract'
import type { ParamDef } from '../gear/types'
import { Knob } from './Knob'

const BPM: ParamDef = { id: 'bpm', label: 'BPM', min: 30, max: 300, default: 120, step: 1, kind: 'knob' }
const VOL: ParamDef = { id: 'vol', label: '음량', min: -40, max: 0, default: -6, step: 0.5, unit: 'dB' }
const METERS: [number, number][] = [
  [2, 4],
  [3, 4],
  [4, 4],
  [6, 8],
  [7, 8],
]
const ACCENT_KO = { accent: '강세', normal: '보통', mute: '묵음' } as const
const SOUND_KO = { click: '클릭', wood: '우드', hat: '하이햇' } as const

export function usePopoverClose(ref: React.RefObject<HTMLElement | null>, keep: string) {
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element
      if (!ref.current?.contains(t) && !t.closest(keep) && !t.closest('.cmenu')) setUi({ popover: null })
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [ref, keep])
}

export function MetronomePopover() {
  const m = useApp((s) => s.metronome)
  const ref = useRef<HTMLDivElement>(null)
  usePopoverClose(ref, '.foot, .ub-metro')
  const set = (patch: Partial<MetronomeSettings>) => A.setMetronome(patch)
  return (
    <div ref={ref} className="popover metro-pop" role="dialog" aria-label="메트로놈">
      <div className="pop-head">
        <span className="pop-title">메트로놈</span>
        <button className="toggle" role="switch" aria-checked={m.on} aria-label="메트로놈 켜기" onClick={() => set({ on: !m.on })} />
      </div>
      <div className="metro-row">
        <Knob def={BPM} value={m.bpm} onChange={(v) => A.setTempo(Math.round(v))} name="메트로놈" size={44} showLabel={false} />
        <div className="metro-bpm num">{m.bpm}</div>
        <button className="btn big" onClick={() => A.tapTempo()}>
          탭 <span className="kbd">T</span>
        </button>
      </div>
      <div className="pop-label">박자</div>
      <div className="seg" role="radiogroup" aria-label="박자">
        {METERS.map(([b, u]) => (
          <button key={`${b}/${u}`} role="radio" aria-checked={m.beats === b && m.unit === u} onClick={() => set({ beats: b, unit: u, accents: Array.from({ length: b }, (_, i) => m.accents[i] ?? (i ? 'normal' : 'accent')) })}>
            {b}/{u}
          </button>
        ))}
      </div>
      <div className="pop-label">박마다</div>
      <div className="beats">
        {Array.from({ length: m.beats }, (_, i) => {
          const a = m.accents[i] ?? 'normal'
          const next = a === 'accent' ? 'normal' : a === 'normal' ? 'mute' : 'accent'
          return (
            <button key={i} className={`beat ${a}`} aria-label={`${i + 1}박 ${ACCENT_KO[a]}`} data-tip={ACCENT_KO[a]} onClick={() => set({ accents: Array.from({ length: m.beats }, (_, k) => (k === i ? next : (m.accents[k] ?? 'normal'))) })}>
              {i + 1}
            </button>
          )
        })}
      </div>
      <div className="pop-label">소리</div>
      <div className="metro-row">
        <div className="seg" role="radiogroup" aria-label="소리">
          {(Object.keys(SOUND_KO) as (keyof typeof SOUND_KO)[]).map((k) => (
            <button key={k} role="radio" aria-checked={m.sound === k} onClick={() => set({ sound: k })}>
              {SOUND_KO[k]}
            </button>
          ))}
        </div>
        <Knob def={VOL} value={m.volumeDb} onChange={(v) => set({ volumeDb: v })} name="메트로놈" size={28} showLabel={false} showValue={false} tip="음량" />
      </div>
      <p className="pop-note faint">소리는 체인을 거치지 않고 바로 출력으로 나가요.</p>
    </div>
  )
}
