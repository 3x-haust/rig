import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

export interface MenuEntry {
  label: string
  hint?: string
  disabled?: boolean
  checked?: boolean
  danger?: boolean
  run?: () => void
  sub?: MenuEntry[]
}
export type MenuItem = MenuEntry | '-'

let current: { x: number; y: number; items: MenuItem[]; onClose?: () => void } | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function openMenu(x: number, y: number, items: MenuItem[], onClose?: () => void) {
  current = { x, y, items, onClose }
  emit()
}

export function closeMenu() {
  const c = current
  current = null
  emit()
  c?.onClose?.()
}

export const menuFromEvent = (e: React.MouseEvent, items: MenuItem[]) => {
  e.preventDefault()
  e.stopPropagation()
  openMenu(e.clientX, e.clientY, items)
}

function List({ items, x, y, level }: { items: MenuItem[]; x: number; y: number; level: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [active, setActive] = useState(-1)
  const [open, setOpen] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({ x: Math.min(x, window.innerWidth - r.width - 4), y: Math.min(y, window.innerHeight - r.height - 4) })
    if (level === 0) el.focus()
  }, [x, y, level])
  const real = items.map((it, i) => ({ it, i })).filter((x): x is { it: MenuEntry; i: number } => x.it !== '-' && !x.it.disabled)
  const pick = (it: MenuEntry) => {
    if (it.sub) return
    closeMenu()
    it.run?.()
  }
  return (
    <div
      ref={ref}
      className="cmenu"
      role="menu"
      tabIndex={-1}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={(e) => {
        const idx = real.findIndex((r) => r.i === active)
        if (e.key === 'ArrowDown') setActive(real[(idx + 1) % real.length]?.i ?? -1)
        else if (e.key === 'ArrowUp') setActive(real[(idx - 1 + real.length) % real.length]?.i ?? -1)
        else if (e.key === 'Enter' || e.key === ' ') {
          const it = items[active]
          if (it && it !== '-') pick(it)
        } else if (e.key === 'ArrowRight') setOpen(active)
        else if (e.key === 'Escape') closeMenu()
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {items.map((it, i) =>
        it === '-' ? (
          <div key={i} className="cmenu-sep" role="separator" />
        ) : (
          <div
            key={i}
            role={it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={it.checked}
            aria-disabled={it.disabled}
            className={`cmenu-item${i === active ? ' active' : ''}${it.disabled ? ' disabled' : ''}${it.danger ? ' danger' : ''}`}
            onPointerEnter={() => {
              setActive(it.disabled ? -1 : i)
              setOpen(it.sub ? i : null)
            }}
            onClick={() => !it.disabled && pick(it)}
          >
            <span className="cmenu-check">{it.checked ? '✓' : ''}</span>
            <span className="cmenu-label">{it.label}</span>
            {it.hint && <span className="cmenu-hint">{it.hint}</span>}
            {it.sub && <span className="cmenu-hint">›</span>}
            {it.sub && open === i && <SubAnchor items={it.sub} level={level + 1} />}
          </div>
        ),
      )}
    </div>
  )
}

function SubAnchor({ items, level }: { items: MenuItem[]; level: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const r = ref.current?.parentElement?.getBoundingClientRect()
    if (r) setAt({ x: r.right - 2, y: r.top - 4 })
  }, [])
  return <span ref={ref}>{at && <List items={items} x={at.x} y={at.y} level={level} />}</span>
}

export function ContextMenuLayer() {
  const c = useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => current,
  )
  useEffect(() => {
    if (!c) return
    const down = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.cmenu')) closeMenu()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      closeMenu()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', closeMenu)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', closeMenu)
    }
  }, [c])
  if (!c) return null
  return <List items={c.items} x={c.x} y={c.y} level={0} />
}
