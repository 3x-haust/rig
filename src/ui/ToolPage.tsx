import { useEffect, useRef, type ReactNode } from 'react'
import { setUi } from '../app/store'
import { Icon } from './Icon'

export function ToolPage({ title, sub, children, foot, onClose }: { title: string; sub?: ReactNode; children: ReactNode; foot?: ReactNode; onClose?: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const close = onClose ?? (() => setUi({ sheet: null }))
  return (
    <section
      className="tool-page"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || (e.target as Element).closest('input, textarea, select')) return
        e.preventDefault()
        close()
      }}
    >
      <header className="tool-head">
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {sub && <span className="tool-sub">{sub}</span>}
        <span className="grow" />
        <button className="btn icon ghost" aria-label="닫기" data-tip="닫기" data-key="Esc" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <div className="tool-scroll">{children}</div>
      {foot && <footer className="tool-foot">{foot}</footer>}
    </section>
  )
}

export function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="tool-row">
      <span className="tool-label">{label}</span>
      <div className="tool-ctl">
        {children}
        {hint && <span className="tool-hint">{hint}</span>}
      </div>
    </div>
  )
}
