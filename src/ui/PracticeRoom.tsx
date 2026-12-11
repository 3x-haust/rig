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
import { PasteYoutube } from './PasteYoutube'
import { PracticeTracks, useMixerControls } from './PracticeTracks'
import { ToolPage } from './ToolPage'

const sounds = { guitar: '기타', bass: '베이스', vocals: '보컬', piano: '피아노', drums: '드럼' }
const parts = { mix: '원곡', solo: '악기만', backing: '악기 뺀 반주', guide: '채보한 음' }
const noteNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const fileName = (p: string) => p.split(/[\\/]/).pop() || p
const filter = [{ name: '오디오', extensions: ['wav', 'mp3', 'm4a', 'mp4', 'flac', 'ogg'] }]
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
const close = () => setUi({ sheet: null })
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
  return (
    <ToolPage title="악기 분리 · 채보 연습실"
        foot={
          <>
            <span role="status" className="practice-status">
              {msg}
            </span>
            <span className="grow" />
            <button className="btn" onClick={close}>
              닫기
            </button>
          </>
        }
      >
        <div className="practice">
          <details className="practice-import" key={ready?.id ?? 'new'} open={!ready || undefined}>
            <summary>{ready ? '다른 음원 분리' : '음원 가져오기'}</summary>
          <fieldset disabled={!!busy}>
            <legend>음원과 악기</legend>
            <div className="practice-row">
              <button className="btn" onClick={() => void pick(false)}>
                {file ? fileName(file) : '음원 파일 선택…'}
              </button>
              <label>
                또는 유튜브 링크
                <input
                  type="url"
                  className="input"
                  value={url}
                  onChange={(e) => changeLink(e.target.value)}
                />
              </label>
              <PasteYoutube disabled={!!busy} onLink={changeLink} onError={setMsg} />
            </div>
            <div className="practice-row">
              {method !== 'all' && (
                <label>
                  악기
                  <select
                    className="input"
                    value={instrument}
                    onChange={(e) => {
                      const i = e.target.value as PracticeInstrument
                      setInstrument(i)
                      if (i !== 'guitar' && i !== 'bass' && method === 'melody') setMethod(model ? 'model' : 'track')
                    }}
                  >
                    {Object.entries(sounds).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                분리 방식
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                  <option value="all">전체 악기 한 번에</option>
                  {(instrument === 'guitar' || instrument === 'bass') && <option value="melody">단선율 추정</option>}
                  <option value="model" disabled={!model}>
                    AI 분리{model ? '' : ' · uv 또는 Demucs 필요'}
                  </option>
                  <option value="track">개별 트랙 사용</option>
                </select>
              </label>
              <label>
                시작 (초)
                <input
                  className="input"
                  type="number"
                  min="0"
                  max="86400"
                  step="1"
                  value={offset}
                  onChange={(e) => setOffset(e.target.value)}
                />
              </label>
              <label>
                길이
                <select className="input" value={length} onChange={(e) => setLength(e.target.value)}>
                  {[8, 16, 30, 60, 120].map((n) => (
                    <option key={n} value={n}>
                      {n}초
                    </option>
                  ))}
                  <option value="all" disabled={!!url}>
                    끝까지 · 최대 15분
                  </option>
                </select>
              </label>
            </div>
            {method === 'track' && (
              <button className="btn" onClick={() => void pick(true)}>
                {stem ? fileName(stem) : '원곡과 같은 시작점·음량의 악기 트랙 선택…'}
              </button>
            )}
            <p className="faint">
              {method === 'all'
                ? multi === false
                  ? '전체 분리를 처음 쓰려면 uv를 설치해 주세요.'
                  : '첫 실행에 AI 도구와 약 1.4GB 모델을 내려받아요. 이 컴퓨터에서 처리하며 곡 길이에 따라 시간이 걸려요.'
                : method === 'melody'
                  ? '가장 잘 들리는 단선율을 추정해요. 같은 음역의 보컬과 코드는 함께 남을 수 있어요.'
                  : method === 'model'
                    ? '처음 실행하면 AI 도구와 6악기 모델을 내려받아요. 모델의 기타 트랙에는 일렉과 어쿠스틱이 함께 담길 수 있어요.'
                    : '믹스에 들어간 개별 트랙을 그대로 빼요. 같은 시점에 내보낸 WAV가 가장 정확해요.'}
            </p>
          </fieldset>
          <div className="practice-row">
            <button className="btn primary" disabled={!validSource || !!busy} onClick={() => void analyze()}>
              {method === 'all' ? '전체 악기 분리' : '분리하고 채보'}
            </button>
            {busy === 'analysis' && (
              <button
                className="btn"
                onClick={() => {
                  setMsg('취소하고 있어요')
                  void call('practice_cancel').catch((e) => setMsg(String(e)))
                }}
              >
                분석 취소
              </button>
            )}
          </div>
          </details>
          {ready && (
            <>
              {ready.stems.length > 0 && <PracticeTracks key={ready.id} ready={ready} controls={mixer}
                canPlay={!!validLoop && !busy} playing={mixerPlaying} pos={cursor ?? Number(a)}
                start={Number(a) || 0} end={Math.min(Number(b) || ready.duration,ready.duration)} loop={loop}
                toggle={() => void toggleMixer()} stop={() => { void work('play', async () => { await stopOwned(); seekMixer(Number(a)) }) }}
                seek={seekMixer} update={updateMix} toggleLoop={() => changeLoop(!loop)}
                save={(t) => void exportTracks(t)} matchGuitar={() => void matchIsolatedTone('electric-guitar')} />}
              <fieldset disabled={!!busy}>
                <legend>
                  구간 연습 · {ready.title} · {clock(ready.offset)}–{clock(ready.offset + ready.duration)}
                </legend>
                <div className="practice-row">
                  <label>
                    A 시작 (구간 초)
                    <input className="input" type="number" min="0" step="any" value={a} onChange={(e) => setA(e.target.value)} />
                  </label>
                  <label>
                    B 끝 (구간 초)
                    <input className="input" type="number" min="0" step="any" value={b} onChange={(e) => setB(e.target.value)} />
                  </label>
                  <label>
                    음높이 유지
                    <select className="input" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                      {[50, 75, 100].map((n) => (
                        <option key={n} value={n}>
                          {n}% 속도
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="practice-check">
                    <input type="checkbox" checked={loop} onChange={(e) => changeLoop(e.target.checked)} />
                    반복
                  </label>
                </div>
                <div className="practice-row">
                  {((ready.stems?.length ? ['mix'] : Object.keys(parts)) as PracticePart[]).map((part) => (
                    <button
                      className="btn"
                      key={part}
                      disabled={!validLoop || (part === 'guide' && !ready.notes.length)}
                      onClick={() => void play(part)}
                    >
                      {parts[part]} 듣기
                    </button>
                  ))}
                  <button className="btn" disabled={!playing} onClick={() => void work('play', stopOwned)}>
                    정지
                  </button>
                </div>
              </fieldset>
              {!ready.stems?.length && <fieldset disabled={!!busy}>
                    <legend>추정한 단선율 · {ready.notes.length}음</legend>
                    {ready.notes.length > 0 ? (
                      <>
                        <p className="faint">음을 누르면 그 음을 A–B 구간으로 잡아요. 줄·프렛은 표준 튜닝 기준이에요.</p>
                        <div className="practice-notes">
                          {ready.notes.slice(page * pageSize, (page + 1) * pageSize).map((n, i) => (
                            <button
                              className="btn practice-note"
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
                              {n.string !== null && (
                                <span>
                                  {n.string}줄 {n.fret}프렛
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                        {ready.notes.length > pageSize && (
                          <div className="practice-row">
                            <button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>
                              이전
                            </button>
                            <span>
                              {page + 1} / {Math.ceil(ready.notes.length / pageSize)}
                            </span>
                            <button
                              className="btn"
                              disabled={(page + 1) * pageSize >= ready.notes.length}
                              onClick={() => setPage(page + 1)}
                            >
                              다음
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="faint">이 구간에서 채보할 단선율을 찾지 못했어요.</p>
                    )}
                    <div className="practice-row">
                      <button className="btn" disabled={!ready.notes.length} onClick={() => void exportPart('midi')}>
                        MIDI 저장…
                      </button>
                      {ready.notes.some((n) => n.string !== null) && (
                        <button className="btn" onClick={() => void exportPart('tab')}>
                          TAB 저장…
                        </button>
                      )}
                      <button className="btn" onClick={() => void exportPart('solo')}>
                        악기 WAV 저장…
                      </button>
                      <button className="btn" onClick={() => void exportPart('backing')}>
                        반주 WAV 저장…
                      </button>
                      <button className="btn" disabled={!validLoop} onClick={() => void matchIsolatedTone()}>
                        A 지점 톤 맞추기…
                      </button>
                    </div>
              </fieldset>}
            </>
          )}
        </div>
    </ToolPage>
  )
}
