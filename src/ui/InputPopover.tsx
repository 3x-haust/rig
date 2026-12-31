import { useRef } from 'react'
import { call } from '../engine/bridge'
import type { PlayerCommand } from '../engine/contract'
import { getState, setState, setUi, useApp } from '../app/store'
import { fetchSound } from '../engine/resolve'
import { toast } from '../app/actions'
import { usePopoverClose } from './Metronome'
import { Icon } from './Icon'
import { Meters } from './Meters'
import { MidiPorts } from './keys/MidiPorts'
import { isTauri } from '../platform'

const GH = 'https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/refs/heads/main/ui/public'
const NAMES = ['Brit - Guitar', 'Cream - Guitar', 'Mayer - Guitar', 'Hotrod - Guitar', 'Power - Guitar', 'Pop Punk - Guitar', 'Groove Thrash - Guitar', 'Metalcore - Guitar', 'Hammer Lead - Guitar', 'Slide Lead - Guitar', 'Jazz Trot - Guitar', 'Smooth - Guitar', 'Celestial - Guitar', 'Stroke - Guitar', 'Pluck - Guitar', 'Downtown - Bass', "Drivin' - Bass", 'Garden - Bass', "Rollin' - Bass", "Smokin' - Bass"]
export const DI_CLIPS = NAMES.map((n) => ({ id: n.toLowerCase().replace(/[^a-z]+/g, '-'), name: n.split(' - ')[0], bass: n.endsWith('Bass'), url: `${GH}/inputs/${encodeURIComponent(n)}.wav` }))

async function player(cmd: PlayerCommand) {
  const st = await call('engine_player', { cmd })
  setState((s) => ({ player: { ...s.player, ...st } }))
}

export async function switchToLiveInput() {
  setState((s) => ({ player: { ...s.player, source: 'live', playing: false } }))
  await player({ op: 'stop' })
}

export async function playClip(id: string) {
  const clip = DI_CLIPS.find((c) => c.id === id)
  if (!clip) return
  setState((s) => ({ player: { ...s.player, clip: id, source: 'player' } }))
  const got = fetchSound(`di:${id}`, [clip.url], `di/${id}.wav`)
  const path = 'path' in got ? got.path : await waitPath(`di:${id}`, clip.url, id)
  if (getState().player.source !== 'player' || getState().player.clip !== id) return
  if (!path) return toast('샘플을 받지 못했어요')
  await player({ op: 'mode', mode: 'chainInput' })
  await player({ op: 'load', path })
  await player({ op: 'play' })
}

async function waitPath(key: string, url: string, id: string) {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 150))
    const st = fetchSound(key, [url], `di/${id}.wav`)
    if ('path' in st) return st.path
    if ('error' in st) return null
  }
  return null
}

export async function playFile() {
  if (!isTauri) return
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({ multiple: false, filters: [{ name: 'WAV', extensions: ['wav'] }] })
  if (!path) return
  setState((s) => ({ player: { ...s.player, clip: String(path), source: 'player' } }))
  await player({ op: 'mode', mode: 'chainInput' })
  await player({ op: 'load', path: String(path) })
  await player({ op: 'play' })
}

export function InputPopover() {
  const pl = useApp((s) => s.player)
  const inst = useApp((s) => s.instrument)
  const ref = useRef<HTMLDivElement>(null)
  usePopoverClose(ref, '.meter')
  const live = pl.source === 'live'
  if (inst === 'keys') return (
    <div ref={ref} className="popover input-pop" role="dialog" aria-label="입력">
      <Meters width={228} only="out" />
      <MidiPorts />
    </div>
  )
  const clips = DI_CLIPS.filter((c) => c.bass === (inst === 'bass'))
  return (
    <div ref={ref} className="popover input-pop" role="dialog" aria-label="입력">
      <Meters width={228} />
      <div className="seg wide" role="radiogroup">
        <button
          role="radio"
          aria-checked={live}
          onClick={() => getState().settings.audio.noInput ? setUi({ sheet: { kind: 'firstRun', step: 0 }, popover: null }) : void switchToLiveInput()}
        >
          기타 입력
        </button>
        <button role="radio" aria-checked={!live} onClick={() => void playClip(pl.clip && DI_CLIPS.some((c) => c.id === pl.clip) ? pl.clip : clips[0].id)}>
          샘플 연주
        </button>
      </div>
      <div className="clip-list disp" role="listbox" aria-label="샘플 연주">
        {clips.map((c) => (
          <button key={c.id} role="option" aria-selected={!live && pl.clip === c.id} className="clip-row" onClick={() => void playClip(c.id)}>
            <span>{c.name}</span>
            {!live && pl.clip === c.id && pl.playing && <span className="led on small" />}
          </button>
        ))}
      </div>
      <div className="metro-row">
        <button className="btn" disabled={live} onClick={() => void player(pl.playing ? { op: 'stop' } : { op: 'play' })}>
          <Icon name={pl.playing ? 'stop' : 'play'} /> {pl.playing ? '멈추기' : '재생'}
        </button>
        <button className="btn" aria-pressed={pl.loop} disabled={live} onClick={() => void player({ op: 'loop', on: !pl.loop })}>
          <Icon name="loop" /> 반복 {pl.loop ? '켬' : '끔'}
        </button>
        <button className="btn ghost" onClick={() => void playFile()}>
          내 DI 파일…
        </button>
      </div>
      {isTauri && <button className="btn" onClick={() => setUi({ sheet: { kind: 'practice' }, popover: null })}>악기 분리 · 채보 연습실…</button>}
    </div>
  )
}
