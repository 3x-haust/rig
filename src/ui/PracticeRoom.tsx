import { useEffect, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { open, save } from '@tauri-apps/plugin-dialog'
import { frame, subscribeFrames } from '../engine/frames'
import { call } from '../engine/bridge'
import {
  type PracticeInstrument,
  type PracticePart,
  type PracticeResult,
  type PracticeStem,
} from '../engine/contract'
import { getState, setState, setUi, useApp } from '../app/store'
import { startAudio } from '../app/audio'
import { youtubeVideo } from '../app/youtube'
import { Fold, PASTE, SourceDrop } from './SourceDrop'
import { PracticeTracks, useMixerControls } from './PracticeTracks'
import { Row, ToolPage } from './ToolPage'
import { Icon } from './Icon'

const sounds = { guitar: '기타', bass: '베이스', vocals: '보컬', piano: '피아노', drums: '드럼' }
const parts = { mix: '원곡', solo: '악기만', backing: '반주만', guide: '채보한 음' }
const noteNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const fileName = (p: string) => p.split(/[\\/]/).pop() || p
const filter = [{ name: '오디오', extensions: ['wav', 'mp3', 'm4a', 'mp4', 'flac', 'ogg'] }]
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
type Ready = PracticeResult & { title: string; offset: number }
const pageSize = 24

export function PracticeRoom() {
  const visible = useApp((s) => s.ui.sheet?.kind === 'practice')
  const [file, setFile] = useState('')
  const [url, setUrl] = useState('')
  const [stem, setStem] = useState('')
  const [instrument, setInstrument] = useState<PracticeInstrument>('guitar')
  const [method, setMethod] = useState<'all' | 'melody' | 'model' | 'track'>('all')
  const [multi, setMulti] = useState<boolean | null>(null)
  const [model, setModel] = useState(false)
  const [offset, setOffset] = useState('0')
  const [length, setLength] = useState('all')
  const [ready, setReady] = useState<Ready | null>(null)
  const [a, setA] = useState('0')
  const [b, setB] = useState('')
  const [speed, setSpeed] = useState(100)
  const [loop, setLoop] = useState(true)
  const [page, setPage] = useState(0)
  const [msg, setMsg] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [busy, setBusy] = useState<'analysis' | 'play' | 'save' | null>(null)
  const working = useRef(false)
  const owned = useRef('')
  const mixer = useMixerControls()
  const mixerPosition = useRef(0)
  const mixerRegion = useRef({ start: 0, end: 0 })
  const lastMix = useRef<null | { path: string; levels: number[] }>(null)
  const sending = useRef(false)
  async function flushMix() {
    if (sending.current) return
    sending.current = true
    try {
      while (lastMix.current) {
        const cmd = lastMix.current
        lastMix.current = null
        await call('engine_player', { cmd: { op: 'stemLevels', ...cmd } })
      }
    } catch (e) { setMsg(String(e)) }
    finally { sending.current = false }
  }
  function updateMix() {
    if (!ready?.directory || getState().player.loaded !== ready.directory) return
    lastMix.current = { path: ready.directory, levels: mixer.levels() }
    void flushMix()
  }
  const playback = useRef({ start: 0, end: 0, speed: 100 })
  const [cursor, setCursor] = useState<number | null>(null)
  const playing = useApp((s) => s.player.loaded === owned.current && s.player.playing)
  useEffect(() => {
    if (!visible) return
    void call('practice_multi_available')
      .then(setMulti)
      .catch(() => setMulti(false))
    void call('practice_model_available')
      .then(setModel)
      .catch(() => setModel(false))
  }, [visible])
  useEffect(() => {
    if (busy !== 'analysis') return
    let alive = true
    const off = listen<string>('practice-progress', (e) => {
      if (alive) setMsg(e.payload)
    })
    return () => {
      alive = false
      void off.then((f) => f()).catch(() => {})
    }
  }, [busy])
  useEffect(() => {
    if (!playing) return
    let last = 0
    return subscribeFrames((frame) => {
      const player = frame.player
      if (!player || player.loaded !== owned.current) return
      if (!player.playing && player.positionSec >= player.lengthSec - 0.002) {
        setState((s) => ({ player: { ...s.player, ...player } }))
        mixerPosition.current = 0
        setCursor(playback.current.end)
        setMsg('재생을 마쳤어요')
      } else if (visible && player.playing && performance.now() - last >= 100) {
        last = performance.now()
        setCursor(playback.current.start + (player.positionSec * playback.current.speed) / 100)
      }
    })
  }, [playing, visible])
  async function work(kind: NonNullable<typeof busy>, task: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(kind)
    setMsg('')
    try {
      await task()
    } catch (e) {
      setMsg(String(e))
    } finally {
      working.current = false
      setBusy(null)
    }
  }
  async function pick(track: boolean) {
    try {
      const path = await open({ multiple: false, filters: filter })
      if (typeof path !== 'string') return
      if (track) setStem(path)
      else {
        setFile(path)
        setUrl('')
      }
    } catch (e) {
      setMsg(String(e))
    }
  }
  async function stopOwned() {
    if (!owned.current || getState().player.loaded !== owned.current) return
    const state = await call('engine_player', { cmd: { op: 'stop' } })
    setState((s) => ({ player: { ...s.player, ...state, playing: false } }))
  }
  const analyze = () =>
    work('analysis', async () => {
      setMsg('음원을 읽고 있어요')
      const start = Number(offset)
      const result = await call('practice_analyze', {
        req: {
          file: file || null,
          youtube: url.trim() || null,
          stem: method === 'track' ? stem : null,
          start,
          seconds: length === 'all' ? null : Number(length),
          instrument,
          method,
        },
      })
      const label = method === 'all' ? '전체 악기' : sounds[instrument]
      await stopOwned()
      mixer.reset()
      mixerPosition.current = 0
      setCursor(0)
      setReady({ ...result, offset: start, title: `${file ? fileName(file) : '유튜브'} · ${label}` })
      setA('0')
      setB(String(Math.ceil(result.duration * 1000) / 1000))
      setPage(0)
      setImportOpen(false)
      setMsg('')
    })
  const play = (part: PracticePart) =>
    work('play', async () => {
      if (!ready) return
      if (!getState().engine.status?.running) await startAudio()
      if (!getState().engine.status?.running) throw Error('오디오 설정에서 출력 장치를 확인해 주세요.')
      setMsg('재생 구간을 준비하고 있어요')
      const start = Number(a)
      const end = Math.min(Number(b), ready.duration)
      const path = await call('practice_preview', {
        id: ready.id,
        part,
        start,
        end,
        speed,
      })
      if (getState().ui.sheet?.kind !== 'practice') return
      await call('engine_player', { cmd: { op: 'stop' } })
      await call('engine_player', { cmd: { op: 'load', path } })
      await call('engine_player', { cmd: { op: 'mode', mode: 'backing' } })
      await call('engine_player', { cmd: { op: 'loop', on: loop } })
      const state = await call('engine_player', { cmd: { op: 'play' } })
      playback.current = { start, end, speed }
      setCursor(start)
      owned.current = path
      setState((s) => ({ player: { ...s.player, ...state, playing: true, source: 'live', clip: null } }))
      const label = parts[part]
      setMsg(`${label} · ${speed}% · ${loop ? '반복 재생' : '재생'}`)
    })
  const mixerPlaying = !!ready?.directory && playing && owned.current === ready.directory
  const seekMixer = (value: number) => {
    if (!ready) return
    const pos = Math.max(Number(a), Math.min(Number(b), value))
    mixerPosition.current = pos
    setCursor(pos)
    if (getState().player.loaded === ready.directory && ready.directory) {
      void call('engine_player', { cmd: { op: 'seek', seconds: Math.max(0, pos - mixerRegion.current.start) } }).catch(e => setMsg(String(e)))
    }
  }
  const toggleMixer = () => work('play', async () => {
    if (!ready?.directory) return
    const path = ready.directory
    if (mixerPlaying) {
      mixerPosition.current = mixerRegion.current.start + (frame.current.player?.positionSec ?? 0)
      await stopOwned()
      setCursor(mixerPosition.current)
      return
    }
    if (!getState().engine.status?.running) await startAudio()
    if (!getState().engine.status?.running) throw Error('오디오 설정에서 출력 장치를 확인해 주세요.')
    const start = Number(a), end = Math.min(Number(b), ready.duration)
    if (getState().player.loaded !== path || mixerRegion.current.start !== start || mixerRegion.current.end !== end) {
      await call('engine_player', { cmd: { op: 'stop' } })
      await call('engine_player', { cmd: { op: 'loadStems', path, start, end, levels: mixer.levels() } })
    }
    if (getState().ui.sheet?.kind !== 'practice') return
    mixerRegion.current = { start, end }
    owned.current = path
    playback.current = { start, end, speed: 100 }
    const pos = mixerPosition.current >= end ? start : Math.max(start, mixerPosition.current)
    await call('engine_player', { cmd: { op: 'mode', mode: 'backing' } })
    await call('engine_player', { cmd: { op: 'loop', on: loop } })
    await call('engine_player', { cmd: { op: 'seek', seconds: pos - start } })
    await call('engine_player', { cmd: { op: 'stemLevels', path, levels: mixer.levels() } })
    const state = await call('engine_player', { cmd: { op: 'play' } })
    setState(s => ({ player: { ...s.player, ...state, loaded: path, playing: true, source: 'live', clip: null } }))
    setMsg('')
  })
  const matchIsolatedTone = (track?: PracticeStem) =>
    work('play', async () => {
      if (!ready) return
      const path = await call('practice_preview', { id: ready.id, part: track ? 'mix' : 'solo', stems: track ? [track] : undefined, start: 0, end: ready.duration, speed: 100 })
      if (getState().ui.sheet?.kind !== 'practice') return
      await stopOwned()
      setUi({ sheet: { kind: 'referenceTone', file: path, start: Math.floor(Number(a) || 0) } })
    })
  const changeLoop = (on: boolean) => {
    if (!playing) {
      setLoop(on)
      return
    }
    void work('play', async () => {
      await call('engine_player', { cmd: { op: 'loop', on } })
      setLoop(on)
    })
  }
  const exportPart = (part: PracticePart | 'midi' | 'tab', track?: PracticeStem) =>
    work('save', async () => {
      if (!ready) return
      const ext = part === 'midi' ? 'mid' : part === 'tab' ? 'txt' : 'wav'
      const path = await save({
        defaultPath: `${ready.title.replace(/[<>:"/\\|?*]/g, '_')}-${track || part}.${ext}`,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      })
      if (!path) return
      await call('practice_export', { id: ready.id, part, path, stem: track })
      setMsg(`${fileName(path)} 저장했어요`)
    })
  const exportTracks = (track?: PracticeStem) => {
    if (track) return exportPart('mix', track)
    return work('save', async () => {
      if (!ready) return
      const folder = await open({ directory: true, multiple: false, title: '전체 WAV를 저장할 폴더 선택' })
      if (typeof folder !== 'string') return
      const output = await call('practice_export_stems', { id: ready.id, folder })
      setMsg(`${output}에 ${ready.stems.length}개 WAV를 저장했어요`)
    })
  }
  function changeLink(value: string) {
    setUrl(value)
    setMsg('')
    if (value) {
      setOffset(String(youtubeVideo(value)?.start ?? 0))
      setFile('')
      if (length === 'all') setLength('16')
    }
  }
  if (!visible) return null
  const validSource =
    !!(file || url.trim()) &&
    offset.trim() !== '' &&
    Number.isInteger(Number(offset)) &&
    Number(offset) >= 0 &&
    Number(offset) <= 86400 &&
    !(url && length === 'all') &&
    (method !== 'all' || multi === true) &&
    (method !== 'track' || !!stem)
  const validLoop =
    ready && a.trim() !== '' && b.trim() !== '' && Number(a) >= 0 && Number(b) > Number(a) && Number(b) <= ready.duration + 0.001
  const methods = [
    ['all', '전체 악기'],
    ['model', '한 악기'],
    ['melody', '단선율'],
    ['track', '내 트랙'],
  ] as const
  const lengths = [['8', '8초'], ['16', '16초'], ['30', '30초'], ['60', '1분'], ['120', '2분'], ['all', '끝까지']] as const
  const needs = method === 'all'
    ? multi === false ? '전체 분리에는 uv가 필요해요' : '처음 한 번 분리 모델(약 1.4GB)을 내려받아요. 모두 이 컴퓨터에서 처리해요'
    : method === 'model'
      ? model ? '고른 악기만 떼어 내요. 일렉과 어쿠스틱 기타는 같이 남을 수 있어요' : '한 악기 분리에는 uv나 Demucs가 필요해요'
      : method === 'melody'
        ? '가장 잘 들리는 한 줄을 찾아 채보해요. 같은 음역의 보컬은 같이 남을 수 있어요'
        : '믹스에 들어간 트랙을 그대로 빼요. 같은 시점에서 내보낸 WAV가 가장 정확해요'
  const showImport = !ready || importOpen
  return (
    <ToolPage title="연습실" sub={ready && !importOpen ? `${ready.title} · ${clock(ready.offset)}–${clock(ready.offset + ready.duration)}` : '곡을 악기별로 나눠서 같이 쳐 봐요'}
        foot={
          <>
            <span role="status" className="tool-status">
              {msg}
            </span>
            <span className="grow" />
            {busy === 'analysis' && (
              <button className="btn" onClick={() => { setMsg('취소하고 있어요'); void call('practice_cancel').catch((e) => setMsg(String(e))) }}>
                취소
              </button>
            )}
            {ready && !importOpen && <button className="btn" disabled={!!busy} onClick={() => setImportOpen(true)}>다른 곡…</button>}
            {showImport && ready && <button className="btn" disabled={!!busy} onClick={() => setImportOpen(false)}>돌아가기</button>}
          </>
        }
      >
        {showImport && (
          <SourceDrop id="practice" title="연습할 곡 넣기" hint={`유튜브 링크를 붙여넣거나(${PASTE}) 음원 파일을 여기에 끌어 놓아요`} link={url} file={file || null} busy={!!busy}
            onLink={changeLink} onFile={(p) => { setFile(p); setUrl(''); setMsg('') }} onClear={() => { setFile(''); setUrl('') }} onError={setMsg}>
            <Fold summary={`${methods.find(([k]) => k === method)?.[1]}${method !== 'all' ? ` · ${sounds[instrument]}` : ''} · ${offset || 0}초부터 ${lengths.find(([k]) => k === length)?.[1]}`}>
              <Row label="나누는 방식" hint={needs}>
                <div className="seg" role="radiogroup" aria-label="나누는 방식">
                  {methods.map(([k, v]) => (
                    <button key={k} role="radio" aria-checked={method === k} disabled={!!busy || (k === 'model' && !model) || (k === 'melody' && instrument !== 'guitar' && instrument !== 'bass')} onClick={() => setMethod(k)}>
                      {v}
                    </button>
                  ))}
                </div>
              </Row>
              {method !== 'all' && (
                <Row label="악기">
                  <div className="seg" role="radiogroup" aria-label="악기">
                    {Object.entries(sounds).map(([k, v]) => (
                      <button key={k} role="radio" aria-checked={instrument === k} disabled={!!busy || (method === 'melody' && k !== 'guitar' && k !== 'bass')}
                        onClick={() => setInstrument(k as PracticeInstrument)}>
                        {v}
                      </button>
                    ))}
                  </div>
                </Row>
              )}
              {method === 'track' && (
                <Row label="악기 트랙" hint="원곡과 시작점·음량이 같은 WAV">
                  <button className="btn" disabled={!!busy} onClick={() => void pick(true)}>트랙 열기…</button>
                  {stem && <span className="tool-file">{fileName(stem)}</span>}
                </Row>
              )}
              <Row label="구간">
                <input className="field num" type="number" min="0" max="86400" step="1" aria-label="시작 초" disabled={!!busy} value={offset} onChange={(e) => setOffset(e.target.value)} />
                <span className="tool-hint">초부터</span>
                <div className="seg" role="radiogroup" aria-label="길이">
                  {lengths.map(([k, v]) => (
                    <button key={k} role="radio" aria-checked={length === k} disabled={!!busy || (k === 'all' && !!url)} onClick={() => setLength(k)}>
                      {v}
                    </button>
                  ))}
                </div>
                {length === 'all' && <span className="tool-hint">최대 15분</span>}
              </Row>
            </Fold>
            <div className="src-go">
              <button className="btn primary big" disabled={!validSource || !!busy} onClick={() => void analyze()}>
                {busy === 'analysis' ? '나누는 중…' : method === 'all' || method === 'track' ? '나누기' : '나누고 채보'}
              </button>
              {method === 'all' && multi !== false && <span className="tool-hint">처음 한 번은 분리 모델(약 1.4GB)을 받아요. 모두 이 컴퓨터에서 처리해요</span>}
              {method === 'all' && multi === false && <span className="tool-hint">전체 분리에는 uv가 필요해요. 설정에서 다른 방식을 골라 주세요</span>}
            </div>
          </SourceDrop>
        )}
        {ready && !showImport && (
          <>
            {ready.stems.length > 0 && <PracticeTracks key={ready.id} ready={ready} controls={mixer}
              canPlay={!!validLoop && !busy} playing={mixerPlaying} pos={cursor ?? Number(a)}
              start={Number(a) || 0} end={Math.min(Number(b) || ready.duration,ready.duration)} loop={loop}
              toggle={() => void toggleMixer()} stop={() => { void work('play', async () => { await stopOwned(); seekMixer(Number(a)) }) }}
              seek={seekMixer} update={updateMix} toggleLoop={() => changeLoop(!loop)}
              save={(t) => void exportTracks(t)} matchGuitar={() => void matchIsolatedTone('electric-guitar')} />}
            <section className="tool-sec" aria-label="구간 연습">
              <Row label="반복 구간">
                <span className="tool-hint">A</span>
                <input className="field num" type="number" min="0" step="any" aria-label="A 시작 초" disabled={!!busy} value={a} onChange={(e) => setA(e.target.value)} />
                <span className="tool-hint">B</span>
                <input className="field num" type="number" min="0" step="any" aria-label="B 끝 초" disabled={!!busy} value={b} onChange={(e) => setB(e.target.value)} />
                <span className="tool-hint">초</span>
                <button className="btn small" disabled={!!busy} onClick={() => { setA('0'); setB(String(Math.ceil(ready.duration * 1000) / 1000)) }}>전체</button>
                {!ready.stems.length && <>
                  <span className="grow" />
                  <button className="toggle" role="switch" aria-checked={loop} aria-label="반복" disabled={!!busy} onClick={() => changeLoop(!loop)} />
                  <span className="tool-hint">반복</span>
                </>}
              </Row>
              {!ready.stems.length && (
                <>
                  <Row label="속도" hint="음높이는 그대로예요">
                    <div className="seg" role="radiogroup" aria-label="속도">
                      {[50, 75, 100].map((n) => (
                        <button key={n} role="radio" aria-checked={speed === n} disabled={!!busy} onClick={() => setSpeed(n)}>
                          {n}%
                        </button>
                      ))}
                    </div>
                  </Row>
                  <Row label="듣기">
                    {(Object.keys(parts) as PracticePart[]).map((part) => (
                      <button className="btn" key={part} disabled={!!busy || !validLoop || (part === 'guide' && !ready.notes.length)} onClick={() => void play(part)}>
                        {parts[part]}
                      </button>
                    ))}
                    <button className="btn" disabled={!playing} onClick={() => void work('play', stopOwned)}>
                      정지
                    </button>
                  </Row>
                </>
              )}
            </section>
            {!ready.stems.length && (
              <section className="tool-sec" aria-label="채보">
                <h2>채보 · {ready.notes.length}음 · 누르면 그 음만 반복</h2>
                {ready.notes.length > 0 ? (
                  <>
                    <div className="practice-notes">
                      {ready.notes.slice(page * pageSize, (page + 1) * pageSize).map((n, i) => (
                        <button
                          className="practice-note"
                          key={i}
                          aria-current={playing && cursor !== null && cursor >= n.start && cursor < n.end ? 'true' : undefined}
                          onClick={() => {
                            setA(String(Number(n.start.toFixed(3))))
                            setB(String(Number(n.end.toFixed(3))))
                          }}
                        >
                          <small>{clock(ready.offset + n.start)}</small>
                          <strong>
                            {noteNames[n.midi % 12]}
                            {Math.floor(n.midi / 12) - 1}
                          </strong>
                          {n.string !== null && <span>{n.string}줄 {n.fret}프렛</span>}
                        </button>
                      ))}
                    </div>
                    {ready.notes.length > pageSize && (
                      <div className="practice-pages">
                        <button className="btn icon small" aria-label="이전 쪽" disabled={page === 0} onClick={() => setPage(page - 1)}><Icon name="prev" size={12} /></button>
                        <span>{page + 1} / {Math.ceil(ready.notes.length / pageSize)}</span>
                        <button className="btn icon small" aria-label="다음 쪽" disabled={(page + 1) * pageSize >= ready.notes.length} onClick={() => setPage(page + 1)}><Icon name="next" size={12} /></button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="practice-pages">이 구간에서는 한 줄 멜로디를 못 찾았어요.</p>
                )}
                <Row label="저장">
                  <button className="btn" disabled={!ready.notes.length} onClick={() => void exportPart('midi')}>MIDI…</button>
                  {ready.notes.some((n) => n.string !== null) && <button className="btn" onClick={() => void exportPart('tab')}>TAB…</button>}
                  <button className="btn" onClick={() => void exportPart('solo')}>악기 WAV…</button>
                  <button className="btn" onClick={() => void exportPart('backing')}>반주 WAV…</button>
                  <span className="grow" />
                  <button className="btn" disabled={!validLoop} onClick={() => void matchIsolatedTone()}>A 지점 톤 맞추기…</button>
                </Row>
              </section>
            )}
          </>
        )}
    </ToolPage>
  )
}
