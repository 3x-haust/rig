import { useRef } from 'react'
import { isPage, useApp } from '../app/store'
import { Stage } from './Stage'
import { Rail, Sidebar } from './Sidebar'
import { Editor } from './Editor'
import { KeyboardStrip } from './keys/KeyboardStrip'
import { Tuner } from './Tuner'
import { ReferenceWorkspace } from './ReferenceTone'
import { PracticeRoom } from './PracticeRoom'
import { Settings } from './Settings'
import type { Layout } from './App'
import '../styles/play.css'
import '../styles/keys.css'

export function Play({ layout }: { layout: Layout }) {
  const sidebar = useApp(s => s.ui.sidebar)
  const pickingSlot = useApp(s => s.ui.slot !== null)
  const tuner = useApp(s => s.ui.tuner)
  const page = useApp(s => isPage(s.ui.sheet))
  const settings = useApp(s => s.ui.sheet?.kind === 'settings')
  // Inserting a pedal can uncover another gear row or a preset under the
  // pointer. The second half of a double click still belongs to the first one.
  const lastPick = useRef<{ x: number; y: number; at: number } | null>(null)
  const guardPick = (e: React.MouseEvent) => {
    if (e.button !== 0 || (e.type === 'click' && !e.detail)) return
    const hit = e.target as Element
    const pick = lastPick.current
    if (pick && e.timeStamp - pick.at <= 450 && Math.hypot(e.clientX - pick.x, e.clientY - pick.y) <= 6) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    lastPick.current = pickingSlot && e.type === 'click' && hit.closest('[data-gear]') && !hit.closest('.fav-btn')
      ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null
  }
  return (
    <main className="play" aria-label="프리셋과 장비" onPointerDownCapture={guardPick} onClickCapture={guardPick}
      onPointerLeave={() => { lastPick.current = null }}
      style={{ height: layout.playH, gridTemplateColumns: `${layout.rail}px ${sidebar ? layout.side + 'px ' : ''}minmax(0, 1fr)` }}>
      <Rail />
      {sidebar && <Sidebar layout={layout} />}
      <div className="console">
        <div className="board" hidden={page}>
          <Stage height={layout.stageH} width={layout.mainW} />
          <Editor layout={layout} />
          {layout.keysH > 0 && !page && <KeyboardStrip height={layout.keysH} />}
        </div>
        <ReferenceWorkspace />
        <PracticeRoom />
        {settings && <Settings />}
        {tuner && <Tuner />}
      </div>
    </main>
  )
}
