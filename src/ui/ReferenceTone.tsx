import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { currentPreset, getState, setUi, useApp } from '../app/store'
import { commit, onPresetCopy } from '../app/edit'
import { chooseTone, compareTone, copyToneSession, toneSession, validSession, type ToneSession } from '../app/toneMatch'
import { youtubeVideo } from '../app/youtube'
import { type MatchMode } from '../engine/rigChoices'
import { ToneResult } from './ToneResult'
import { Fold, PASTE, SourceDrop } from './SourceDrop'
import { Row, ToolPage } from './ToolPage'
import { isTauri } from '../platform'

const basename = (s: string) => s.split(/[\\/]/).pop()

function seconds(value: string) {
  const parts = /^(?:(\d{1,2}):)?(\d{1,4}):([0-5]\d)$/.exec(value.trim())
  if (!parts) return /^\d+$/.test(value.trim()) ? Number(value) : NaN
  if (parts[1] && Number(parts[2]) > 59) return NaN
  return Number(parts[1] ?? 0) * 3600 + Number(parts[2]) * 60 + Number(parts[3])
}

interface Source {
  file?: string
  link?: string
  start?: number
}

function ReferenceToneSheet({ initial, onClose }: { initial: Source; onClose: () => void }) {
  const preset = useApp(currentPreset)
  const key = useApp(s => s.cur)
  const [file, setFile] = useState<string | null>(initial.file ?? null)
  const [link, setLink] = useState(initial.link ?? '')
  const [di, setDi] = useState<string | null>(null)
  const [start, setStart] = useState(String(initial.start ?? youtubeVideo(initial.link ?? '')?.start ?? 0))
  const [mode, setMode] = useState<MatchMode>('free')
  const [match, setMatch] = useState<ToneSession | null>(null)
  const session = useRef<ToneSession | null>(null)
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const editingTime = useRef(false)
  const at = seconds(start)
  const validTime = Number.isInteger(at) && at >= 0 && at <= 86400
  const proposal = match?.results[index]
  const stale = !!match && !validSession(match, preset, key)
  const applied = match?.results.findIndex(r => r.rig === preset) ?? -1

  useEffect(() => onPresetCopy(event => {
    if (!session.current || busy) return
    const moved = copyToneSession(session.current, event)
    if (!moved) return
    session.current = moved
    setMatch(moved)
  }), [busy])

  const changeSource = (url: string, path: string | null) => {
    session.current = null
    editingTime.current = false
    setMatch(null)
    setError('')
    setFile(path)
    setLink(url)
    setStart(String(youtubeVideo(url)?.start ?? 0))
    setAttempt(n => n + 1)
  }

  useEffect(() => {
    if ((!file && !link) || !validTime || !isTauri) {
      setBusy(false)
      return
    }
    const s = getState()
    const before = currentPreset(s)
    const previous = session.current
    const base = previous && validSession(previous, before, s.cur) ? previous : toneSession()
    let cancelled = false
    setBusy(true)
    setMatch(null)
    setError('')
    const timer = window.setTimeout(async () => {
      editingTime.current = false
      try {
        const results = await compareTone(base, { file, youtube: link || null, start: at, mode, di }, () => cancelled)
        if (!results || cancelled) return
        const live = getState()
        if (live.cur !== base.key || currentPreset(live) !== before) {
          throw new Error('분석하는 동안 프리셋이 바뀌었어요. 현재 톤으로 다시 비교해 주세요.')
        }
        // Do not change the sound under a player who has returned to the board.
        if (live.ui.sheet?.kind === 'referenceTone') chooseTone(base, results[0])
        const next = { ...base, results }
        session.current = next
        setMatch(next)
        setIndex(0)
      } catch (e) {
        if (!cancelled) setError(String(e))
      } finally {
        if (!cancelled) setBusy(false)
      }
    }, editingTime.current ? 550 : 0)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [file, link, at, validTime, mode, di, attempt])

  const pickDi = async () => {
    try {
      const path = await open({ multiple: false, filters: [{ name: '오디오', extensions: ['wav', 'mp3', 'flac', 'm4a', 'ogg', 'mp4'] }] })
      if (typeof path === 'string') setDi(path)
    } catch (e) { setError(String(e)) }
  }
  const choose = (i: number) => {
    if (!match || !chooseTone(match, i < 0 ? undefined : match.results[i])) return
    if (i >= 0) setIndex(i)
  }
  const status = error || (!validTime ? '시작 시간은 80 또는 1:20처럼 입력해 주세요.'
    : !isTauri ? '음원 분석은 데스크톱 앱에서만 돼요'
    : stale ? '프리셋이 바뀌었어요. 현재 톤으로 다시 비교해 주세요.'
    : busy ? '12초 구간을 분석하고 있어요. 끝나면 가장 가까운 톤으로 바뀌어요.'
    : proposal ? applied >= 0 ? '선택한 톤이 보드에 적용됐어요. 다른 후보도 눌러서 바로 연주해 보세요.' : '원래 톤으로 연주 중이에요. 후보를 누르면 바로 바뀌어요.'
    : '링크나 파일을 넣으면 가장 가까운 톤이 바로 적용돼요.')
  const sub = proposal ? proposal.count + '개 후보 중 상위 ' + match?.results.length + '개 · ' + (di ? '내 DI' : '가상 연주') + ' 기준'
    : '기타나 베이스가 잘 들리는 12초 구간을 비교해요'
  return <ToolPage title="톤 맞추기" onClose={onClose} sub={sub} foot={<>
    <span className={'tool-status' + (error || !validTime ? ' err' : '')} role="status">{status}</span>
    <span className="grow" />
    {preset.referenceTone && !busy && <button className="btn small" onClick={() => {
      commit('레퍼런스 EQ 해제', p => ({ ...p, referenceTone: undefined }))
      onClose()
    }}>EQ 보정 해제</button>}
    {(stale || error) && (file || link) && <button className="btn" disabled={!validTime || busy || !isTauri} onClick={() => setAttempt(n => n + 1)}>다시 비교</button>}
  </>}>
    <SourceDrop id="tone" title="닮고 싶은 톤 넣기" hint={'유튜브 링크를 붙여넣거나(' + PASTE + ') 음원 파일을 끌어 놓으세요.'} link={link} file={file} busy={false}
      onLink={url => changeSource(url, null)} onFile={path => changeSource('', path)} onClear={() => changeSource('', null)} onError={setError}>
      <Row label="시작 시간" hint="초 또는 분:초 · 바꾸면 이 구간으로 다시 맞춰요">
        <input id="ref-start" className="field num" type="text" placeholder="1:20" maxLength={8} aria-label="솔로 시작 시간"
          aria-invalid={!validTime} value={start} onChange={e => { editingTime.current = true; setStart(e.target.value) }} />
        {busy && <span className="tone-busy">비교 중…</span>}
      </Row>
      <Fold summary={(mode === 'pedals' ? '페달 조합만' : '앰프·마이킹 포함') + (di ? ' · DI 있음' : '')}>
        <Row label="비교할 후보">
          <div className="seg" role="radiogroup" aria-label="비교할 후보">
            <button role="radio" aria-checked={mode === 'pedals'} onClick={() => setMode('pedals')}>페달 조합만</button>
            <button role="radio" aria-checked={mode === 'free'} onClick={() => setMode('free')}>앰프·마이킹 포함</button>
          </div>
        </Row>
        <Row label={preset.instrument === 'bass' ? '베이스 원음' : '내 기타 원음'} hint="같은 프레이즈를 녹음한 DI가 있으면 더 정확해요">
          <button className="btn" onClick={() => void pickDi()}>{di ? '바꾸기…' : 'DI 열기…'}</button>
          {di && <><span className="tool-file">{basename(di)}</span><button className="btn small" onClick={() => setDi(null)}>빼기</button></>}
        </Row>
      </Fold>
    </SourceDrop>
    {proposal && match && <section className="tone-compare" aria-label="톤 비교">
      <div className="tone-rank">
        {match.results.map((r, i) => <button key={i} aria-pressed={applied === i} disabled={stale} onClick={() => choose(i)}>
          <b>0{i + 1}</b>{r.name}
        </button>)}
      </div>
      <div className="seg" aria-label="연주 톤">
        <button aria-pressed={applied < 0 && !stale} disabled={stale} onClick={() => choose(-1)}>A · 원래 톤</button>
        <button aria-pressed={applied >= 0} disabled={stale} onClick={() => choose(index)}>B · 후보 톤</button>
      </div>
    </section>}
    {proposal && <ToneResult proposal={proposal} />}
  </ToolPage>
}

// Keep the result and source available when switching back to the pedalboard.
export function ReferenceWorkspace() {
  const sheet = useApp(s => s.ui.sheet)
  const visible = sheet?.kind === 'referenceTone'
  const [source, setSource] = useState<(Source & { request: number }) | null>(null)
  useEffect(() => {
    if (sheet?.kind !== 'referenceTone') return
    setSource(old => !old || sheet.file || sheet.link
      ? { request: (old?.request ?? 0) + 1, file: sheet.file, start: sheet.start, link: sheet.link }
      : old)
  }, [sheet])
  const close = () => { setUi({ sheet: null }); setSource(null) }
  return source ? <div hidden={!visible} className="reference-workspace">
    <ReferenceToneSheet key={source.request} initial={source} onClose={close} />
  </div> : null
}
