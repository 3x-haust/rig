import { useEffect, useState } from 'react'
import { Play } from './Play'
import { editingRack, useApp, setUi, getState } from '../app/store'
import { closeSidebar } from '../app/actions'
import { isWin } from '../platform'
import { TitleBar } from './TitleBar'
import { TopBar } from './TopBar'
import { Banner } from './Banner'
import { Sidebar } from './Sidebar'
import { Stage } from './Stage'
import { Editor } from './Editor'
import { Floor } from './Floor'
import { ToastView } from './Toast'
import { ReferenceWorkspace } from './ReferenceTone'
import { PracticeRoom } from './PracticeRoom'
import { Sheets } from './Sheets'
import { ContextMenuLayer } from './ContextMenu'
import { TooltipLayer } from './Tooltip'
import { Tuner } from './Tuner'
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
  sideDocked: boolean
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

export function computeLayout(W: number, H: number, ui: { sidebar: boolean; sideWidth: number; split: number | null; floor?: boolean }, banner: boolean, fullscreen: boolean): Layout {
  const wide = W >= 2200
  const short = H < 760
  const narrow = W < 1280
  const title = isWin && !fullscreen ? 32 : 0
  const top = 62
  const util = 44
  const floor = ui.floor ? (H - title >= 1000 ? 168 : short ? 64 : 140) : 0
  const ban = banner ? 36 : 0
  const sideDocked = ui.sidebar && !narrow
  const side = wide && ui.sideWidth === 300 ? 360 : Math.max(320, Math.min(420, ui.sideWidth === 300 ? 360 : ui.sideWidth))
  const mid = H - title - top - util - floor - ban
  const want = ui.split ?? Math.round(mid * 0.24)
  const stageH = Math.max(short ? 124 : 138, Math.min(mid - 260, want, 260))
  return { W, H, wide, short, narrow, title, top, floor, util, banner: ban, side, sideDocked, stageH, editH: mid - stageH, mainW: W - (sideDocked ? side : 0) }
}

export default function App() {
  const { W, H } = useWindowSize()
  const fs = useFullscreen()
  const ui = useApp((s) => s.ui)
  const banner = useApp((s) => Boolean(s.engine.deviceLost || s.engine.fallback || s.ui.updateReady))
  const rack = useApp(editingRack)
  const L = computeLayout(W, H, rack ? ui : { ...ui, floor: false }, banner, fs)

  useEffect(() => {
    if (window.innerWidth < 1280 && getState().ui.sidebar) setUi({ sidebar: false })
  }, [])

  useEffect(() => {
    requestAnimationFrame(() => !getState().ui.sheet && document.querySelector<HTMLElement>('#region-stage [aria-selected="true"]')?.focus({ preventScroll: true }))
  }, [])

  const sheet = ui.sheet
  const tool = sheet?.kind === 'referenceTone' || sheet?.kind === 'practice'
  return (
    <div className="app" style={{ '--side-w': `${L.side}px`, '--foot': `${Math.floor((W - 32 - 48) / 10)}px` } as React.CSSProperties} data-wide={L.wide || undefined} data-short={L.short || undefined}>
      {L.title > 0 && <TitleBar />}
      <TopBar narrow={W < 1200} rack={rack} />
      <div className="studio-shell"><div className="studio-content">
      {banner && <Banner />}
      <div hidden={tool}>
      {!rack ? <Play layout={L} /> : <>
      <div className="main" style={{ height: L.stageH + L.editH }}>
        {ui.sidebar && <Sidebar layout={L} />}
        {ui.sidebar && !L.sideDocked && <div className="side-scrim" onPointerDown={closeSidebar} />}
        <div className="work" style={{ width: L.mainW }}>
          <div className="stage-wrap" style={{ height: L.stageH }}>
            <Stage width={L.mainW} height={L.stageH} />
            {ui.tuner && <Tuner />}
          </div>
          <Splitter layout={L} />
          <Editor layout={L} />
        </div>
      </div>
      {ui.floor && <Floor layout={L} />}
      </>}
      <UtilityBar rack={rack} />
      </div>
      <ReferenceWorkspace />
      <PracticeRoom />
      </div></div>
      <ToastView floor={L.floor + L.util} />
      <Sheets />
      <ContextMenuLayer />
      <TooltipLayer />
      <div id="live" className="sr-only" aria-live="polite" />
    </div>
  )
}

function Splitter({ layout }: { layout: Layout }) {
  if (layout.short) return <div className="split-line" />
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="horizontal"
      aria-label="체인과 장비 경계"
      onDoubleClick={() => setUi({ split: null })}
      onPointerDown={(e) => {
        e.preventDefault()
        const y0 = e.clientY
        const h0 = layout.stageH
        const move = (ev: PointerEvent) => setUi({ split: Math.round(h0 + (ev.clientY - y0)) })
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          document.body.classList.remove('resizing-v')
        }
        document.body.classList.add('resizing-v')
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      }}
    />
  )
}
