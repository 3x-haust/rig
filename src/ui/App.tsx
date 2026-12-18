import { useEffect, useState } from 'react'
import { Play } from './Play'
import { useApp } from '../app/store'
import { isWin } from '../platform'
import { TitleBar } from './TitleBar'
import { TopBar } from './TopBar'
import { Banner } from './Banner'
import { Floor } from './Floor'
import { ToastView } from './Toast'
import { ReferenceWorkspace } from './ReferenceTone'
import { PracticeRoom } from './PracticeRoom'
import { Sheets } from './Sheets'
import { ContextMenuLayer } from './ContextMenu'
import { TooltipLayer } from './Tooltip'
import { UtilityBar } from './UtilityBar'

export interface Layout {
  W: number
  H: number
  wide: boolean
  short: boolean
  narrow: boolean
  title: number
  top: number
  floor: number
  util: number
  banner: number
  side: number
  playH: number
  stageH: number
  editH: number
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

export function computeLayout(W: number, H: number, ui: { sidebar: boolean; sideWidth: number; floor: boolean }, banner: boolean, fullscreen: boolean): Layout {
  const title = isWin && !fullscreen ? 32 : 0
  const top = 62
  const util = 44
  const ban = banner ? 36 : 0
  const available = H - title - top - util - ban
  const floor = !ui.floor ? 0 : available >= 880 ? 168 : available >= 690 ? 140 : 64
  const playH = available - floor
  const side = ui.sidebar
    ? Math.max(320, Math.min(420, W - 640, ui.sideWidth === 300 ? 360 : ui.sideWidth))
    : Math.round(Math.min(268, Math.max(218, W * 0.205)))
  const mainW = W - side
  const stageH = 48
  const editH = Math.round(Math.max(240, Math.min(470, (playH - stageH) * 0.53)))
  return { W, H, wide: mainW >= 1800, short: playH < 650, narrow: mainW < 980, title, top, floor, util, banner: ban, side, playH, stageH, editH, mainW }
}

export default function App() {
  const { W, H } = useWindowSize()
  const fs = useFullscreen()
  const ui = useApp((s) => s.ui)
  const banner = useApp((s) => Boolean(s.engine.deviceLost || s.engine.fallback || s.ui.updateReady))
  const L = computeLayout(W, H, ui, banner, fs)
  const sheet = ui.sheet
  const tool = sheet?.kind === 'referenceTone' || sheet?.kind === 'practice'
  return (
    <div className="app" style={{ '--side-w': `${L.side}px`, '--foot': `${Math.floor((W - 32 - 48) / 10)}px` } as React.CSSProperties} data-wide={L.wide || undefined} data-short={L.short || undefined}>
      {L.title > 0 && <TitleBar />}
      <TopBar narrow={W < 1200} />
      <div className="studio-shell">
        <div className="studio-content">
          {banner && <Banner />}
          <div hidden={tool}>
            <Play layout={L} />
            {ui.floor && <Floor layout={L} />}
            <UtilityBar />
          </div>
          <ReferenceWorkspace />
          <PracticeRoom />
        </div>
      </div>
      <ToastView floor={L.floor + L.util} />
      <Sheets />
      <ContextMenuLayer />
      <TooltipLayer />
      <div id="live" className="sr-only" aria-live="polite" />
    </div>
  )
}
