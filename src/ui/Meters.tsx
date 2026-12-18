import { useEffect, useRef } from 'react'
import { frame, toDb } from '../engine/frames'
import { call } from '../engine/bridge'
import { getState, setUi, useApp } from '../app/store'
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

export function Meters({ noInput, width }: { noInput: boolean; width: number }) {
  const W = width
  const popover = useApp((s) => s.ui.popover)
  const source = useApp((s) => s.player.source)
  const inRef = useRef<HTMLCanvasElement>(null)
  const outRef = useRef<HTMLCanvasElement>(null)
  const inClip = useRef<HTMLButtonElement>(null)
  const outClip = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLDivElement>(null)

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
    let clipIn = false
    let clipOut = false
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      if (document.hidden) return
      const f = frame.current
      const stale = performance.now() - frame.at > 500
      const i = stale ? { peak: 0, rms: 0, clip: false } : f.input
      const o = stale ? { peak: 0, rms: 0, clip: false } : f.output
      if (ctx[0]) drawBar(ctx[0], 0, i.peak, i.rms, holds[0], W)
      if (ctx[1]) drawBar(ctx[1], 0, o.peak, o.rms, holds[1], W)
      if (i.clip !== clipIn) {
        clipIn = i.clip
        inClip.current?.classList.toggle('on', clipIn)
        if (clipIn && !getState().ui.clipNoticeShown) {
          setUi({ clipNoticeShown: true })
          tip.current?.classList.add('show')
          setTimeout(() => tip.current?.classList.remove('show'), 6000)
        }
      }
      if (o.clip !== clipOut) {
        clipOut = o.clip
        outClip.current?.classList.toggle('on', clipOut)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [noInput, W])

  const clear = () => void call('engine_clear_clips').catch(() => undefined)

  return (
    <div className="meters">
      <div className="meter">
        <button className="meter-label link" aria-haspopup="dialog" aria-expanded={popover === 'input'} data-tip="입력 · 샘플 연주" onClick={() => setUi({ popover: popover === 'input' ? null : 'input' })}>
          {source === 'player' ? '샘플' : '입력'}
        </button>
        {noInput ? (
          <button className="btn small no-input" onClick={() => setUi({ sheet: { kind: 'firstRun', step: 0 } })}>
            입력 연결
          </button>
        ) : (
          <>
            <canvas ref={inRef} style={{ width: W, height: H }} aria-hidden="true" />
            <button ref={inClip} className="clip-dot" aria-label="입력 클립 표시 끄기" data-tip="입력 클립 · 누르면 꺼져요" onClick={clear} />
          </>
        )}
        {popover === 'input' && <InputPopover />}
        <div ref={tip} className="clip-tip" role="status">
          입력이 너무 커요. 인터페이스 게인을 줄이세요.
        </div>
      </div>
      <div className="meter">
        <span className="meter-label">출력</span>
        <canvas ref={outRef} style={{ width: W, height: H }} aria-hidden="true" />
        <button ref={outClip} className="clip-dot" aria-label="출력 클립 표시 끄기" data-tip="출력 클립 · 마스터 리미터가 막았어요" onClick={clear} />
      </div>
    </div>
  )
}
