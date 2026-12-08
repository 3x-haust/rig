import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Tip {
  text: string
  key?: string
  rect: DOMRect
}

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  useEffect(() => {
    let timer = 0
    let warmUntil = 0
    let target: Element | null = null
    const hide = () => {
      clearTimeout(timer)
      if (target) warmUntil = performance.now() + 500
      target = null
      setTip(null)
    }
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]')
      if (el === target) return
      clearTimeout(timer)
      if (!el) return hide()
      target = el
      setTip(null)
      const show = () => {
        if (target !== el || !document.contains(el)) return
        setTip({ text: el.getAttribute('data-tip') ?? '', key: el.getAttribute('data-key') ?? undefined, rect: el.getBoundingClientRect() })
      }
      if (performance.now() < warmUntil) show()
      else timer = window.setTimeout(show, 600)
    }
    window.addEventListener('pointerover', over)
    window.addEventListener('pointerdown', hide, true)
    window.addEventListener('keydown', hide, true)
    window.addEventListener('wheel', hide, { passive: true })
    return () => {
      window.removeEventListener('pointerover', over)
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('keydown', hide, true)
      window.removeEventListener('wheel', hide)
    }
  }, [])
  useLayoutEffect(() => {
    if (!tip || !ref.current) return
    const w = ref.current.offsetWidth
    const h = ref.current.offsetHeight
    let y = tip.rect.bottom + 6
    if (y + h > window.innerHeight - 4) y = tip.rect.top - h - 6
    const x = Math.max(4, Math.min(window.innerWidth - w - 4, tip.rect.left + tip.rect.width / 2 - w / 2))
    setPos({ x, y })
  }, [tip])
  if (!tip) return null
  return (
    <div ref={ref} className="tooltip" role="tooltip" style={{ left: pos.x, top: pos.y }}>
      {tip.text}
      {tip.key && <span className="tooltip-key">{tip.key}</span>}
    </div>
  )
}
