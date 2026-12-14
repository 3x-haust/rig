import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { currentPreset, getState, setUi, useApp } from '../app/store'
import { commit } from '../app/edit'
import { select, toast } from '../app/actions'
import { rigChoices, type MatchMode } from '../engine/rigChoices'
import { monitorTone } from '../engine/sync'
import { ToneResult, type ToneProposal } from './ToneResult'
import { call } from '../engine/bridge'
import { Fold, PASTE, SourceDrop } from './SourceDrop'
import { Row, ToolPage } from './ToolPage'
import { isTauri } from '../platform'

const basename = (s: string) => s.split(/[\\/]/).pop()


function seconds(value: string) {
  const parts = /^(?:(\d{1,2}):)?(\d{1,4}):([0-5]\d)$/.exec(value.trim())
  if (!parts) return /^\d+$/.test(value.trim()) ? Number(value) : NaN
  if (parts[1] && Number(parts[2]) > 59) return NaN
  return Number(parts[1] ?? 0)*3600 + Number(parts[2])*60 + Number(parts[3])
}

function linkedStart(link: string) {
  try {
    const url = new URL(link)
    const value = url.searchParams.get('t') ?? url.searchParams.get('start') ?? new URLSearchParams(url.hash.slice(1)).get('t')
    if (!value) return 0
    if (/^\d+$/.test(value)) return Math.min(86400, Number(value))
    const time = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value)
    return time ? Math.min(86400, Number(time[1] || 0) * 3600 + Number(time[2] || 0) * 60 + Number(time[3] || 0)) : 0
  } catch { return 0 }
}

export function ReferenceToneSheet({ initialFile, initialStart, onClose }: { initialFile?: string; initialStart?: number; onClose?: () => void }) {
  const close = () => { setUi({ sheet: null }); onClose?.() }
  const preset = useApp(currentPreset)
  const [file, setFile] = useState<string | null>(initialFile ?? null)
  const [link, setLink] = useState('')
  const [di, setDi] = useState<string | null>(null)
  const [start, setStart] = useState(String(initialStart ?? 0))
  const [mode, setMode] = useState<MatchMode>('free')
  const [results, setResults] = useState<ToneProposal[]>([])
  const [index, setIndex] = useState(0)
  const [listen, setListen] = useState(false)
  const visible = useApp(s => s.ui.sheet?.kind === 'referenceTone')
  const proposal = results[index]
  const stale = !!proposal && preset !== proposal.source
  useEffect(() => {
    if (visible && listen && proposal && !stale) {
      return monitorTone(proposal.source, { ...proposal.rig, referenceTone: proposal.tone })
    }
  }, [visible, listen, proposal, stale])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const pick = async (dry: boolean) => {
    try {
      const path = await open({ multiple: false, filters: [{ name: '오디오', extensions: ['wav', 'mp3', 'flac', 'm4a', 'ogg', 'mp4'] }] })
      if (typeof path !== 'string') return
      if (dry) setDi(path)
      else { setFile(path); setLink('') }
      setError('')
    } catch (e) { setError(String(e)) }
  }
  const changeLink = (value: string) => {
    setLink(value)
    setError('')
    if (value) { setFile(null); setStart(String(linkedStart(value))) }
  }
  const match = async () => {
    const key = getState().cur
    setBusy(true)
    setError('')
    try {
      const choices = await rigChoices(preset, mode)
      if (!choices.length) throw new Error('후보 페달을 넣을 자리가 없어요. 리그에서 페달 한 칸을 비운 뒤 다시 비교해 주세요.')
      const result = await call('engine_match_reference', { spec: choices[0].spec, alternatives: choices.slice(1).map(c => c.spec), file, youtube: link.trim() || null, start: seconds(start), di, bass: preset.instrument === 'bass' })
      if (!mounted.current) return
      if (getState().cur !== key || currentPreset(getState()) !== preset) throw new Error('프리셋이 바뀌었어요. 다시 분석해 주세요')
      const ranked = result.ranked.map(({ candidate, tone, beforeDb, afterDb }) => {
        const selected = choices[candidate]
        if (!selected) throw new Error('리그 비교 결과를 확인할 수 없어요.')
        return { name: selected.name, pedalIds: selected.pedalIds, changes: selected.changes, rig: selected.preset, source: preset, tone, count: choices.length, beforeDb, afterDb }
      })
      if (!ranked.length) throw new Error('비교할 리그가 없어요.')
      setIndex(0)
      setListen(false)
      setResults(ranked)
    } catch (e) { if (mounted.current) setError(String(e)) }
    finally { if (mounted.current) setBusy(false) }
  }
  const valid = start.trim() !== '' && !!(file || link.trim()) && Number.isInteger(seconds(start)) && seconds(start) >= 0 && seconds(start) <= 86400
  const apply = () => {
    if (!proposal) return
    if (currentPreset(getState()) !== proposal.source) {
      setResults([]); setError('프리셋이 바뀌었어요. 다시 분석해 주세요.'); return
    }
    commit('레퍼런스 리그 적용', () => ({ ...proposal.rig, referenceTone: proposal.tone }))
    if (proposal.pedalIds[0]) select(proposal.pedalIds[0])
    toast(proposal.name + ' 리그를 적용했어요', true)
    close()
  }
  const status = error || (!proposal && (!Number.isFinite(seconds(start)) || seconds(start) > 86400) ? '시작 시간을 80 또는 1:20처럼 입력해 주세요.' : stale ? '프리셋이 바뀌었어요. 다시 비교해 주세요.' : proposal ? (listen ? 'B · 선택한 후보로 연주 중' : 'A · 원래 톤으로 연주 중') : busy ? '음원을 읽고 후보 리그를 하나씩 연주해 비교하고 있어요' : !isTauri ? '음원 분석은 데스크톱 앱에서만 돼요' : '')
  return <ToolPage title="톤 맞추기" onClose={close} sub={proposal ? `${proposal.count}개 후보 중 상위 ${results.length}개 · ${di ? "내 DI" : "가상 연주"} 기준` : '레퍼런스 솔로 12초와 리그 후보를 비교해요'} foot={<>
    <span className={`tool-status${error ? ' err' : ''}`} role="status">{status}</span>
    <span className="grow" />
    {proposal && <button className="btn" onClick={() => { setResults([]); setListen(false) }}>다시 비교</button>}
    {proposal && <button className="btn primary" disabled={stale} onClick={apply}>이 리그 적용</button>}
  </>}>
    {proposal ? <>
      <section className="tone-compare" aria-label="톤 비교">
        <div className="tone-rank">
          {results.map((r, i) => <button key={i} aria-pressed={index === i} disabled={stale}
            onClick={() => { setIndex(i); setListen(true) }}>
            <b>0{i + 1}</b>{r.name}
          </button>)}
        </div>
        <div className="seg" aria-label="연주 톤">
          <button aria-pressed={!listen || stale} onClick={() => setListen(false)}>A · 원래 톤</button>
          <button aria-pressed={listen && !stale} disabled={stale} onClick={() => setListen(true)}>B · 후보 톤</button>
        </div>
      </section>
      <ToneResult proposal={proposal} />
    </> : (
      <SourceDrop id="tone" title="닮고 싶은 톤 넣기" hint={`솔로가 나오는 유튜브 링크를 붙여넣거나(${PASTE}) 음원 파일을 끌어 놓아요`} link={link} file={file} busy={busy}
        onLink={changeLink} onFile={(p) => { setFile(p); setLink(''); setError('') }} onClear={() => { setFile(null); setLink('') }} onError={setError}>
        <Row label="솔로 시작" hint="초 또는 분:초로 입력해요. 여기서 12초를 분석해요">
          <input id="ref-start" className="field num" type="text" placeholder="1:20" maxLength={8} aria-label="솔로 시작 시간" disabled={busy} value={start} onChange={e => setStart(e.target.value)} />
        </Row>
        <Fold summary={`${mode === 'pedals' ? '페달 조합만' : '앰프·마이킹 포함'}${di ? ' · DI 있음' : ''}`}>
          <Row label="비교할 후보">
            <div className="seg" role="radiogroup" aria-label="비교할 후보">
              <button role="radio" aria-checked={mode === 'pedals'} disabled={busy} onClick={() => setMode('pedals')}>페달 조합만</button>
              <button role="radio" aria-checked={mode === 'free'} disabled={busy} onClick={() => setMode('free')}>앰프·마이킹 포함</button>
            </div>
          </Row>
          <Row label={preset.instrument === 'bass' ? '베이스 원음' : '내 기타 원음'} hint="같은 프레이즈를 녹음한 DI가 있으면 더 정확해요">
            <button className="btn" disabled={busy} onClick={() => void pick(true)}>{di ? '바꾸기…' : 'DI 열기…'}</button>
            {di && <span className="tool-file">{basename(di)}</span>}
          </Row>
          {preset.referenceTone && <Row label="EQ 보정">
            <span className="tool-hint">이 프리셋에 레퍼런스 EQ가 걸려 있어요</span>
            <button className="btn small" disabled={busy} onClick={() => { commit('레퍼런스 EQ 해제', p => ({ ...p, referenceTone: undefined })); close() }}>해제</button>
          </Row>}
        </Fold>
        <div className="src-go">
          <button className="btn primary big" disabled={!valid || busy || !isTauri} onClick={() => void match()}>{busy ? '비교 중…' : '비교하기'}</button>
        </div>
      </SourceDrop>
    )}
  </ToolPage>
}


// Keep an in-flight comparison and its source when the user visits another workspace.
export function ReferenceWorkspace() {
  const sheet = useApp(s => s.ui.sheet)
  const visible = sheet?.kind === 'referenceTone'
  const [session, setSession] = useState<{ file?: string; start?: number } | null>(null)
  useEffect(() => {
    if (sheet?.kind !== 'referenceTone') return
    setSession(old => !old || (sheet.file && (sheet.file !== old.file || sheet.start !== old.start))
      ? { file: sheet.file, start: sheet.start } : old)
  }, [sheet])
  return session ? <div hidden={!visible} className="reference-workspace">
    <ReferenceToneSheet key={JSON.stringify(session)} initialFile={session.file} initialStart={session.start} onClose={() => setSession(null)} />
  </div> : null
}
