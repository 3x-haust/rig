import { useEffect, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { call } from '../engine/bridge'
import { buildMenu, runAction } from '../app/menu'
import { getState, isEdited, presetLabel, useApp } from '../app/store'
import { openMenu, type MenuItem } from './ContextMenu'
import { Icon } from './Icon'
import { isTauri } from '../platform'

const winOp = (f: (w: ReturnType<typeof getCurrentWindow>) => Promise<unknown>) => {
  if (isTauri) void f(getCurrentWindow()).catch(() => undefined)
}

const accelText = (a?: string) => a?.replace('CmdOrCtrl', 'Ctrl').replace(/\+/g, '+')

export function TitleBar() {
  const title = useApp((s) => presetLabel(s, s.cur))
  const edited = useApp((s) => isEdited(s, s.cur))
  const [max, setMax] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const snapTimer = useRef(0)

  useEffect(() => {
    if (!isTauri) return
    const w = getCurrentWindow()
    const f = () => void w.isMaximized().then(setMax).catch(() => undefined)
    f()
    const un = w.onResized(f)
    return () => void un.then((u) => u())
  }, [])

  const showMenu = (id: string, el: HTMLElement) => {
    const m = buildMenu(getState()).find((x) => x.id === id)
    if (!m) return
    const r = el.getBoundingClientRect()
    const items: MenuItem[] = m.items.map((it) => (it === 'sep' ? '-' : { label: it.text, hint: accelText(it.accel) ?? it.hint, disabled: it.enabled === false, checked: it.checked ?? undefined, run: () => runAction(it.id) }))
    setOpen(id)
    openMenu(r.left, r.bottom, items, () => setOpen(null))
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return
      const m = buildMenu(getState()).find((x) => e.code === `Key${x.mnemonic}`)
      if (!m) return
      const el = document.querySelector<HTMLElement>(`[data-menu="${m.id}"]`)
      if (!el) return
      e.preventDefault()
      showMenu(m.id, el)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const menus = buildMenu(getState())

  return (
    <div
      className="titlebar"
      data-tauri-drag-region
      onDoubleClick={(e) => e.target === e.currentTarget && winOp((w) => w.toggleMaximize())}
      onContextMenu={(e) => {
        e.preventDefault()
        if (isTauri) void call('window_system_menu', { x: e.clientX, y: e.clientY }).catch(() => undefined)
      }}
    >
      <img className="titlebar-icon" src="/app-icon.svg" alt="" width={16} height={16} draggable={false} />
      <nav className="titlebar-menu" role="menubar" aria-label="메뉴">
        {menus.map((m) => (
          <button
            key={m.id}
            role="menuitem"
            data-menu={m.id}
            className={open === m.id ? 'open' : ''}
            onPointerDown={(e) => {
              e.preventDefault()
              if (open === m.id) return
              showMenu(m.id, e.currentTarget)
            }}
            onPointerEnter={(e) => open && open !== m.id && showMenu(m.id, e.currentTarget)}
          >
            {m.text}
          </button>
        ))}
      </nav>
      <div className="titlebar-title" data-tauri-drag-region>
        RIG — {title}
        {edited ? ' ●' : ''}
      </div>
      <div className="titlebar-caption">
        <button aria-label="최소화" onClick={() => winOp((w) => w.minimize())}>
          <Icon name="min" />
        </button>
        <button
          aria-label={max ? '이전 크기로' : '최대화'}
          onClick={() => winOp((w) => w.toggleMaximize())}
          onPointerEnter={() => {
            clearTimeout(snapTimer.current)
            snapTimer.current = window.setTimeout(() => isTauri && void call('window_snap_overlay').catch(() => undefined), 600)
          }}
          onPointerLeave={() => clearTimeout(snapTimer.current)}
        >
          <Icon name={max ? 'restore' : 'max'} />
        </button>
        <button className="close" aria-label="닫기" onClick={() => winOp((w) => w.close())}>
          <Icon name="close" />
        </button>
      </div>
    </div>
  )
}
