import { useEffect, useRef, type ReactNode } from 'react'
import { setUi } from '../app/store'

export function ToolPage({ title, children, foot }: { title: string; children: ReactNode; foot: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  return <main className="tool-page" aria-label={title} onKeyDown={(e) => {
    if (e.key !== 'Escape' || (e.target as Element).closest('input, textarea, select')) return
    e.preventDefault()
    setUi({ sheet: null })
  }}>
    <div className="tool-scroll"><div className="tool-inner">
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      <div className="tool-body">{children}</div>
    </div></div>
    <footer className="tool-foot"><div>{foot}</div></footer>
  </main>
}
