import { useEffect, useRef, useState } from 'react'
import * as A from '../app/actions'
import { setUi, useApp } from '../app/store'
import { call } from '../engine/bridge'
import type { ImportedFile } from '../engine/contract'
import { capturesOf, FORMAT_LABEL } from '../gear/catalog'
import { gearInfo } from '../gear/model'
import type { Block, SoundRef } from '../model/types'
import { soundFromFile } from '../app/files'
import { openExternal } from '../app/t3k'
import { isTauri } from '../platform'
import { usePopoverClose } from './Metronome'

const same = (a?: SoundRef, b?: SoundRef) => JSON.stringify(a ?? { type: 'circuit' }) === JSON.stringify(b ?? { type: 'circuit' })

export function SoundPopover({ block }: { block: Block }) {
  const ref = useRef<HTMLDivElement>(null)
  const original = useRef(block.sound)
  const offline = useApp((s) => s.ui.offline)
  const [files, setFiles] = useState<ImportedFile[]>([])
  usePopoverClose(ref, '.chip-wrap, .ed-actions')
  const g = gearInfo(block.gear)
  const caps = g?.pedal ? capturesOf(g.pedal).filter((s) => s.kind !== 'ir') : []

  useEffect(() => {
    void call('library_files')
      .then((f) => setFiles(f.filter((x) => x.kind === 'nam' || x.kind === 'aidax' || x.kind === 'proteus')))
      .catch(() => undefined)
    ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
  }, [])

  const pick = (s: SoundRef | undefined) => A.setSound(block.id, s)
  const close = () => setUi({ popover: null })

  const row = (key: string, s: SoundRef | undefined, title: string, sub?: React.ReactNode) => (
    <button key={key} role="option" aria-selected={same(block.sound, s)} className="snd-row" onClick={() => pick(s)} onDoubleClick={close}>
      <span>{title}</span>
      {sub && <span className="faint">{sub}</span>}
    </button>
  )

  return (
    <div
      ref={ref}
      className="popover sound-pop"
      role="dialog"
      aria-label="소리 고르기"
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          close()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (!same(block.sound, original.current)) pick(original.current)
          close()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          e.stopPropagation()
          const els = [...(ref.current?.querySelectorAll<HTMLElement>('.snd-row') ?? [])]
          const i = els.indexOf(document.activeElement as HTMLElement)
          const next = els[Math.max(0, Math.min(els.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
          next?.focus()
          next?.click()
        }
      }}
    >
      <div className="snd-list" role="listbox" aria-label="소리">
        {g?.kind === 'pedal' && row('circuit', { type: 'circuit' }, '회로', '페달 회로를 계산해요')}
        {caps.length > 0 && <div className="snd-head">라이브러리 캡처{caps.length > 1 && g?.kind !== 'box' ? ' · 노브에 따라 섞임' : ''}</div>}
        {caps.map((c) =>
          row(
            c.id,
            { type: 'capture', id: c.id },
            [c.model, c.settings].filter(Boolean).join(' · ') || c.id,
            <>
              {FORMAT_LABEL[c.kind]} ·{' '}
              <span
                className="link"
                role="link"
                onClick={(e) => {
                  e.stopPropagation()
                  void openExternal(c.sourceUrl)
                }}
              >
                {c.author}
              </span>
            </>,
          ),
        )}
        {files.length > 0 && <div className="snd-head">내 캡처</div>}
        {files.map((f) => {
          const s = soundFromFile(f)
          return s ? row(f.id, s, s.type === 'file' ? s.name : f.name, s.type === 'file' ? s.format : '') : null
        })}
        {block.sound?.type === 't3k' && (
          <>
            <div className="snd-head">TONE3000</div>
            {row('t3k', block.sound, block.sound.title, `만든 사람 ${block.sound.author ?? ''} · Powered by TONE3000`)}
          </>
        )}
      </div>
      <div className="snd-foot">
        <button className="btn small" disabled={offline} data-tip={offline ? '오프라인이에요' : undefined} onClick={() => void import('../app/t3k').then((m) => m.pickFromT3k(block.id))}>
          TONE3000에서 고르기…
        </button>
        <button
          className="btn small"
          disabled={!isTauri}
          onClick={async () => {
            const { open } = await import('@tauri-apps/plugin-dialog')
            const path = await open({ multiple: false, filters: [{ name: '캡처', extensions: ['nam', 'json', 'aidax'] }] })
            if (!path) return
            const { dropFiles } = await import('../app/files')
            await dropFiles([String(path)], { kind: 'block', id: block.id })
          }}
        >
          파일 불러오기…
        </button>
        <span className="faint snd-keys">↵ 확정 · esc 원래대로</span>
      </div>
    </div>
  )
}
