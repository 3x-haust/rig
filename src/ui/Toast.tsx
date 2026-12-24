import { useEffect } from 'react'
import { setUi, useApp } from '../app/store'
import * as A from '../app/actions'
import { isMac } from '../platform'

export function ToastView({ floor }: { floor: number }) {
  const t = useApp((s) => s.ui.toast)
  useEffect(() => {
    if (!t) return
    const id = window.setTimeout(() => setUi((u) => (u.toast?.id === t.id ? { toast: null } : {})), 5000)
    return () => clearTimeout(id)
  }, [t])
  if (!t) return null
  return (
    <div className="toast" role="status" style={{ bottom: floor + 16 }}>
      <span>{t.text}</span>
      {t.undo && (
        <button
          className="btn small"
          onClick={() => {
            setUi({ toast: null })
            if (typeof t.undo === 'function') t.undo()
            else A.undo()
          }}
        >
          되돌리기{t.undo === true && <span className="kbd">{isMac ? '⌘Z' : 'Ctrl+Z'}</span>}
        </button>
      )}
    </div>
  )
}
