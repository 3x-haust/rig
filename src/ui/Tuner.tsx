import { useEffect, useRef } from 'react'
import * as A from '../app/actions'
import { frame } from '../engine/frames'
import { call } from '../engine/bridge'
import { getState, setState, useApp } from '../app/store'
import { persist } from '../app/persist'

const GUITAR = [40, 45, 50, 55, 59, 64]
const BASS = [23, 28, 33, 38, 43]
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export function Tuner() {
  const inst = useApp((s) => s.instrument)
  const a4 = useApp((s) => s.settings.a4)
  const note = useRef<HTMLSpanElement>(null)
  const oct = useRef<HTMLSpanElement>(null)
  const needle = useRef<HTMLDivElement>(null)
  const read = useRef<HTMLDivElement>(null)
  const strings = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const list = inst === 'bass' ? BASS : GUITAR

  useEffect(() => {
    let raf = 0
    let lastSay = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const t = frame.current.tuner
      const ok = t && t.clarity > 0.5
      root.current?.classList.toggle('idle', !ok)
      if (!ok || !t) {
        if (note.current) note.current.textContent = '—'
        if (oct.current) oct.current.textContent = ''
        if (read.current) read.current.textContent = '줄을 튕겨 보세요'
        return
      }
      const cents = Math.max(-50, Math.min(50, t.cents))
      const inTune = Math.abs(cents) <= 2
      if (note.current) note.current.textContent = t.note
      if (oct.current) oct.current.textContent = String(t.octave)
      if (needle.current) {
        needle.current.style.left = `${50 + cents}%`
        needle.current.classList.toggle('ok', inTune)
      }
      if (read.current) read.current.textContent = `${cents > 0 ? '+' : ''}${Math.round(cents)} 센트 · ${t.hz.toFixed(1)} Hz`
      const near = list.reduce((b, m) => (Math.abs(m - t.midi) < Math.abs(b - t.midi) ? m : b), list[0])
      strings.current?.querySelectorAll<HTMLElement>('[data-midi]').forEach((el) => el.classList.toggle('near', Number(el.dataset.midi) === near))
      const now = performance.now()
      if (now - lastSay > 1000) {
        lastSay = now
        A.announce(`${t.note}, ${inTune ? '맞음' : `${Math.abs(Math.round(cents))}센트 ${cents < 0 ? '낮음' : '높음'}`}`)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [list])

  const setA4 = (v: number) => {
    const s = getState()
    const a = Math.max(430, Math.min(450, v))
    setState({ settings: { ...s.settings, a4: a } })
    persist('settings')
    void call('engine_tuner', { on: true, a4: a })
  }

  const ticks = []
  for (let c = -50; c <= 50; c += 5) ticks.push(<span key={c} className={`tick${c % 25 === 0 ? ' long' : ''}`} style={{ left: `${50 + c}%` }} />)

  return (
    <div ref={root} className="tuner idle" role="dialog" aria-label="튜너">
      <div className="tuner-head">
        <span className="tuner-mute">
          <span className="led on" style={{ '--led': '#ff3b30' } as React.CSSProperties} /> 소리 꺼짐
        </span>
        <div className="tuner-a4">
          <span className="dim">기준 A</span>
          <button className="btn small icon" aria-label="기준 음 내리기" onClick={() => setA4(a4 - 1)}>
            −
          </button>
          <span className="disp num a4">{a4}</span>
          <button className="btn small icon" aria-label="기준 음 올리기" onClick={() => setA4(a4 + 1)}>
            +
          </button>
        </div>
        <button className="btn small" onClick={() => A.setTuner(false)}>
          닫기 <span className="kbd">T</span>
        </button>
      </div>
      <div className="tuner-note">
        <span ref={note}>—</span>
        <sub ref={oct} />
      </div>
      <div className="tuner-scale">
        <div className="zone" />
        {ticks}
        <div ref={needle} className="needle" style={{ left: '50%' }} />
      </div>
      <div ref={read} className="tuner-read num dim">
        줄을 튕겨 보세요
      </div>
      <div ref={strings} className="tuner-strings">
        {list.map((m) => (
          <span key={m} data-midi={m} className="disp">
            {NAMES[m % 12]}
          </span>
        ))}
      </div>
    </div>
  )
}
