import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { isMac, isTauri } from '../platform'
import { youtubeVideo } from '../app/youtube'
import { Icon } from './Icon'
import { PasteYoutube } from './PasteYoutube'

export const PASTE = isMac ? '⌘V' : 'Ctrl+V'
const AUDIO = ['wav', 'mp3', 'm4a', 'mp4', 'flac', 'ogg']
const name = (p: string) => p.split(/[\\/]/).pop() || p
const looksLikeUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim())
const invalidUrl = '공개 유튜브 영상 주소를 넣어 주세요.'

export function SourceDrop({ id, title, hint, link, file, busy, onLink, onFile, onClear, onError, children }: {
  id: string
  title: string
  hint: string
  link: string
  file: string | null
  busy: boolean
  onLink: (url: string) => void
  onFile: (path: string) => void
  onClear: () => void
  onError: (msg: string) => void
  children?: ReactNode
}) {
  const [over, setOver] = useState(false)
  const [typing, setTyping] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const has = !!(file || link.trim())
  const accept = (text: string) => {
    if (busy) return
    if (!youtubeVideo(text)) return onError(invalidUrl)
    setTyping(false)
    onLink(text.trim())
  }
  const drop = useEffectEvent((e: Event) => {
    const d = (e as CustomEvent<{ id: string; paths: string[] }>).detail
    if (d.id !== id || busy || !box.current?.offsetParent) return
    const path = d.paths.find((p) => AUDIO.includes(p.split('.').pop()?.toLowerCase() ?? ''))
    if (path) onFile(path)
    else onError('음원 파일(wav, mp3, m4a, mp4, flac, ogg)을 넣어 주세요.')
  })
  const paste = useEffectEvent((e: ClipboardEvent) => {
    if (e.defaultPrevented || busy || !box.current?.offsetParent) return
    if ((e.target as Element | null)?.closest?.('input, textarea')) return
    const text = e.clipboardData?.getData('text') ?? ''
    if (!looksLikeUrl(text)) return
    e.preventDefault()
    accept(text)
  })

  useEffect(() => {
    const hover = (e: Event) => {
      const pos = (e as CustomEvent<{ x: number; y: number } | null>).detail
      const r = box.current?.getBoundingClientRect()
      setOver(!!(pos && r && pos.x >= r.left && pos.x <= r.right && pos.y >= r.top && pos.y <= r.bottom))
    }
    window.addEventListener('rig:audio-drop', drop)
    window.addEventListener('rig:file-over', hover)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('rig:audio-drop', drop)
      window.removeEventListener('rig:file-over', hover)
      window.removeEventListener('paste', paste)
    }
  }, [])

  const pick = async () => {
    try {
      const path = await open({ multiple: false, filters: [{ name: '오디오', extensions: AUDIO }] })
      if (typeof path === 'string') onFile(path)
    } catch (e) {
      onError(String(e))
    }
  }

  return (
    <section ref={box} className={`src-drop${has ? ' has' : ''}${over ? ' over' : ''}`} data-drop={`audio:${id}`} aria-label={title}
      onDragOver={e => {
        if (!busy && e.dataTransfer.types.some(t => t === 'text/plain' || t === 'text/uri-list')) {
          e.preventDefault()
          setOver(true)
        }
      }}
      onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setOver(false) }}
      onDrop={e => {
        const link = e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(line => line && !line.startsWith('#'))
          ?? e.dataTransfer.getData('text/plain')
        if (!link) return
        e.preventDefault()
        setOver(false)
        accept(link)
      }}>
      {!has ? (
        <div className="src-empty">
          <Icon name="audio" size={28} />
          <h2>{title}</h2>
          <p>{hint}</p>
          {typing ? (
            <input
              autoFocus
              type="url"
              className="field src-url"
              placeholder="https://youtu.be/…"
              spellCheck={false}
              disabled={busy}
              aria-label="유튜브 영상 주소"
              onPaste={e => {
                const text = e.clipboardData.getData('text/plain')
                if (!youtubeVideo(text)) return
                e.preventDefault()
                accept(text)
              }}
              onBlur={e => e.currentTarget.value.trim() ? accept(e.currentTarget.value) : setTyping(false)}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                if (e.key === 'Enter') { e.preventDefault(); accept(e.currentTarget.value) }
                if (e.key === 'Escape') { e.stopPropagation(); setTyping(false) }
              }}
            />
          ) : (
            <div className="src-acts">
              <PasteYoutube disabled={busy} onLink={accept} onError={msg => { setTyping(true); onError(msg) }} primary />
              <button className="btn" disabled={busy || !isTauri} onClick={() => void pick()}>
                파일 열기…
              </button>
            </div>
          )}
          {!typing && (
            <button className="src-type" onClick={() => setTyping(true)}>
              링크 직접 입력
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="src-line">
            <span className="src-kind">{file ? '파일' : '유튜브'}</span>
            <span className="src-name" title={file ?? link}>
              {file ? name(file) : link}
            </span>
            <button className="btn icon ghost small" aria-label="다른 곡" data-tip="다른 곡" disabled={busy} onClick={onClear}>
              <Icon name="close" size={12} />
            </button>
          </div>
          {children}
        </>
      )}
    </section>
  )
}

export function Fold({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`src-fold${open ? ' open' : ''}`}>
      <button className="src-fold-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>설정</span>
        <span className="faint">{summary}</span>
        <Icon name="down" size={12} />
      </button>
      {open && <div className="src-fold-body">{children}</div>}
    </div>
  )
}
