import { useEffect, useState } from 'react'
import { Play } from './Play'
import { currentPreset, useApp } from '../app/store'
import { isWin } from '../platform'
import { TitleBar } from './TitleBar'
import { TopBar } from './TopBar'
import { Banner } from './Banner'
import { Floor } from './Floor'
import { ToastView } from './Toast'
import { Sheets } from './Sheets'
import { ContextMenuLayer } from './ContextMenu'
import { TooltipLayer } from './Tooltip'

export interface Layout {
  W: number
  H: number
  wide: boolean
  short: boolean
  narrow: boolean
  title: number
  top: number
  floor: number
  rail: number
  banner: number
  side: number
  playH: number
  stageH: number
  editH: number
  /** Height of the playable keyboard, 0 without one. */
  keysH: number
  mainW: number
}

function useWindowSize() {
  const [s, set] = useState({ W: window.innerWidth, H: window.innerHeight })
  useEffect(() => {
    const f = () => set({ W: window.innerWidth, H: window.innerHeight })
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return s
}

function useFullscreen() {
  const [fs, set] = useState(false)
  useEffect(() => {
    const f = () => set(Boolean(document.fullscreenElement) || (window.innerHeight === screen.height && window.innerWidth === screen.width))
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return fs
}

export function computeLayout(W: number, H: number, ui: { sidebar: boolean; sideWidth: number; floor: boolean }, banner: boolean, fullscreen: boolean, layers = 0): Layout {
  const title = isWin && !fullscreen ? 32 : 0
  const top = 48
  const rail = 48
  const ban = banner ? 36 : 0
  const available = H - title - top - ban
  const floor = !ui.floor ? 0 : available >= 880 ? 168 : available >= 690 ? 140 : 64
  const playH = available - floor
  const side = ui.sidebar ? Math.round(Math.max(232, Math.min(420, W - rail - 672, ui.sideWidth))) : 0
  const mainW = W - rail - side
  const keysH = layers ? 20 + layers * 21 + (playH < 650 ? 72 : 96) : 0
  const stageH = Math.round(Math.max(132, Math.min(330, (playH - keysH) * (layers ? 0.24 : 0.36))))
  const editH = playH - stageH - keysH
  return { W, H, wide: mainW >= 1800, short: playH - keysH < 650, narrow: mainW < 980, title, top, floor, rail, banner: ban, side, playH, stageH, editH, keysH, mainW }
}

export default function App() {
  const { W, H } = useWindowSize()
  const fs = useFullscreen()
  const ui = useApp((s) => s.ui)
  const banner = useApp((s) => Boolean(s.engine.deviceLost || s.engine.fallback || s.ui.updateReady))
  const layers = useApp((s) => currentPreset(s).layers?.length ?? 0)
  const L = computeLayout(W, H, ui, banner, fs, layers)
  return (
    <div className="app" style={{ '--side-w': `${L.side}px`, '--foot': `${Math.floor((W - 32 - 48) / 10)}px` } as React.CSSProperties} data-wide={L.wide || undefined} data-short={L.short || undefined}>
      {L.title > 0 && <TitleBar />}
      <TopBar inset={L.side ? L.side + L.rail : 0} />
      <div className="studio-shell">
        <div className="studio-content">
          {banner && <Banner />}
          <Play layout={L} />
          {ui.floor && <Floor layout={L} />}
        </div>
      </div>
      <ToastView floor={L.floor + 58} />
      <Sheets />
      <ContextMenuLayer />
      <TooltipLayer />
      <div id="live" className="sr-only" aria-live="polite" />
    </div>
  )
}
