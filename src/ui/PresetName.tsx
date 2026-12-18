import { useLayoutEffect, useRef } from 'react'
import { renamePreset } from '../app/actions'

export function PresetName({ presetKey, name, onClose }: { presetKey: string; name: string; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useLayoutEffect(() => { input.current?.select() }, [])
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save) renamePreset(presetKey, input.current?.value ?? '')
    onClose()
  }
  return (
    <input ref={input} className="field preset-rename" defaultValue={name} maxLength={32}
      aria-label="프리셋 이름" onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') return
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      onBlur={() => finish(true)} />
  )
}
