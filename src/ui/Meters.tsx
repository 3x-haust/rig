import { useEffect, useRef, useState } from 'react'
import { frame, subscribeFrames, toDb } from '../engine/frames'
import { call } from '../engine/bridge'
import { refreshStatus, startAudio } from '../app/audio'
import { openExternal } from '../app/t3k'
import { isMac } from '../platform'
import { setUi, useApp } from '../app/store'
import { InputPopover } from './InputPopover'

const H = 6
const LO = -60

interface Hold {
  db: number
  at: number
}

function drawBar(g: CanvasRenderingContext2D, y: number, peak: number, rms: number, hold: Hold, W: number) {
  const xOf = (db: number) => Math.max(0, Math.min(1, (db - LO) / -LO)) * W
  g.fillStyle = '#15181a'
  g.fillRect(0, y, W, H)
  const p = toDb(peak)
  const r = toDb(rms)
  const now = performance.now()
  if (p >= hold.db || now - hold.at > 1500) {
    hold.db = p
    hold.at = now
  }
  const zones: [number, number, string][] = [
    [LO, -12, '#67d6a4'],
    [-12, -3, '#f3b23a'],
    [-3, 0, '#ff3b30'],
  ]
  for (const [lvl, alpha] of [
    [p, 0.4],
    [r, 1],
  ] as const) {
    g.globalAlpha = alpha
    for (const [from, to, color] of zones) {
      const x0 = xOf(from)
      const x1 = Math.min(xOf(to), xOf(lvl))
      if (x1 <= x0) continue
      g.fillStyle = color
      g.fillRect(x0, y, x1 - x0, H)
    }
  }
  g.globalAlpha = 1
  if (hold.db > LO) {
    g.fillStyle = hold.db > -3 ? '#ff3b30' : '#eceae4'
    g.fillRect(Math.min(W - 2, xOf(hold.db)), y, 2, H)
  }
}

/** Input and output level. Used inside the input popover. */
export function Meters({ width: W, only }: { width: number; only?: 'out' }) {
  const inRef = useRef<HTMLCanvasElement>(null)
  const outRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const dpr = window.devicePixelRatio || 1
    const ctx = [inRef.current, outRef.current].map((c) => {
      if (!c) return null
      c.width = W * dpr
      c.height = H * dpr
      const g = c.getContext('2d')!
      g.scale(dpr, dpr)
      return g
    })
    const holds = [{ db: -120, at: 0 }, { db: -120, at: 0 }]
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      if (document.hidden) return
      const stale = performance.now() - frame.at > 500
      const i = stale ? SILENT : frame.current.input
      const o = stale ? SILENT : frame.current.output
      if (ctx[0]) drawBar(ctx[0], 0, i.peak, i.rms, holds[0], W)
      if (ctx[1]) drawBar(ctx[1], 0, o.peak, o.rms, holds[1], W)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [W])

  return (
    <div className="meters" aria-hidden="true">
      <div className="meter" hidden={only === 'out'}><span className="meter-label">입력</span><canvas ref={inRef} style={{ width: W, height: H }} /></div>
      <div className="meter"><span className="meter-label">출력</span><canvas ref={outRef} style={{ width: W, height: H }} /></div>
    </div>
  )
}

const SILENT = { peak: 0, rms: 0 }

/** One dot and a word for the whole audio path. Levels, samples and devices open from here. */
export function InputStatus() {
  const popover = useApp((s) => s.ui.popover)
  const source = useApp((s) => s.player.source)
  const noInput = useApp((s) => s.settings.audio.noInput || s.engine.status?.config?.input === null)
  const off = useApp((s) => Boolean(s.engine.error || s.engine.deviceLost) || s.engine.status?.running === false)
  const [clip, setClip] = useState<'in' | 'out' | null>(null)
  useEffect(() => subscribeFrames((f) => setClip(f.input.clip ? 'in' : f.output.clip ? 'out' : null)), [])
  const denied = useApp((s) => isMac && !s.settings.audio.noInput && s.engine.status?.micPermission === 'denied')
  useEffect(() => {
    if (!denied) return
    // Back from System Settings: pick the input up without a restart.
    const check = () => void refreshStatus().then((s) => { if (s.micPermission === 'granted') void startAudio() }).catch(() => undefined)
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [denied])
  const keys = useApp((s) => s.instrument === 'keys')
  const midi = useApp((s) => s.midi.ports.some((p) => p.on))
  const [state, text] = keys && !off && clip !== 'out' ? (midi ? ['ok', 'MIDI 연결됨'] : ['idle', 'MIDI 건반 없음']) : denied && source !== 'player' ? ['bad', '마이크 권한 꺼짐'] : off ? ['bad', '오디오 꺼짐']
    : clip === 'in' ? ['bad', '입력이 너무 커요']
    : clip === 'out' ? ['bad', '출력이 너무 커요']
    : source === 'player' ? ['ok', '샘플 재생']
    : noInput ? ['idle', '입력 없음'] : ['ok', '연결됨']
  return (
    <div className="meter status">
      <button className="status-btn" data-state={state} aria-haspopup="dialog" aria-expanded={popover === 'input'} data-tip={keys ? '건반 · 소리 크기' : '입력 · 소리 크기 · 샘플 연주'}
        onClick={() => {
          if (denied && !keys && source !== 'player') return void openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone')
          if (clip) void call('engine_clear_clips').catch(() => undefined)
          setUi({ popover: popover === 'input' ? null : 'input' })
        }}>
        <span className="status-dot" aria-hidden="true" />{text}
      </button>
      {popover === 'input' && <InputPopover />}
    </div>
  )
}
