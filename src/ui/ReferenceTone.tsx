import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { currentPreset, getState, setUi, useApp } from '../app/store'
import { commit } from '../app/edit'
import { select, toast } from '../app/actions'
import { rigChoices, type MatchMode } from '../engine/rigChoices'
import { ToneResult, type ToneProposal } from './ToneResult'
import { call } from '../engine/bridge'
import { PasteYoutube } from './PasteYoutube'
import { ToolPage } from './ToolPage'
import { isTauri } from '../platform'

const basename = (s: string) => s.split(/[\\/]/).pop()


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
  const close = () => { setUi({ sheet: null, sidebar: false }); onClose?.() }
  const preset = useApp(currentPreset)
  const [file, setFile] = useState<string | null>(initialFile ?? null)
  const [link, setLink] = useState('')
  const [di, setDi] = useState<string | null>(null)
  const [start, setStart] = useState(String(initialStart ?? 0))
  const [mode, setMode] = useState<MatchMode>('pedals')
  const [proposal, setProposal] = useState<ToneProposal | null>(null)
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
      const result = await call('engine_match_reference', { spec: choices[0].spec, alternatives: choices.slice(1).map(c => c.spec), file, youtube: link.trim() || null, start: Number(start), di, bass: preset.instrument === 'bass' })
      if (!mounted.current) return
      if (getState().cur !== key || currentPreset(getState()) !== preset) throw new Error('프리셋이 바뀌었어요. 다시 분석해 주세요')
      const selected = choices[result.candidate]
      if (!selected) throw new Error('리그 비교 결과를 확인할 수 없어요.')
      setProposal({ name: selected.name, pedalIds: selected.pedalIds, changes: selected.changes, rig: selected.preset, source: preset, tone: result.tone, count: choices.length })
    } catch (e) { if (mounted.current) setError(String(e)) }
    finally { if (mounted.current) setBusy(false) }
  }
  const valid = start.trim() !== '' && !!(file || link.trim()) && Number.isInteger(Number(start)) && Number(start) >= 0 && Number(start) <= 86400
  const apply = () => {
    if (!proposal) return
    if (currentPreset(getState()) !== proposal.source) {
      setProposal(null); setError('프리셋이 바뀌었어요. 다시 분석해 주세요.'); return
    }
    commit('레퍼런스 리그 적용', () => ({ ...proposal.rig, referenceTone: proposal.tone }))
    if (proposal.pedalIds[0]) select(proposal.pedalIds[0])
    toast(proposal.name + ' 리그를 적용했어요', true)
    close()
  }
  return <ToolPage title="레퍼런스 톤 맞추기" foot={<>
    <button className="btn" onClick={proposal ? () => setProposal(null) : close}>{proposal ? '다시 비교' : '리그로 돌아가기'}</button>
    <span className="grow" />
    <button className="btn primary" disabled={!valid || busy || !isTauri} onClick={proposal ? apply : () => void match()}>
      {proposal ? '이 리그 적용' : busy ? '리그 비교 중…' : '리그 비교하기'}
    </button>
  </>}>
    {proposal ? <ToneResult proposal={proposal} /> : <div className="tone-source">
      <p>솔로가 잘 들리는 12초로 페달 조합, 앰프 설정, 캐비닛 마이킹을 비교해요. 결과를 보고 적용할 수 있어요.</p>
      <fieldset className="match-mode" disabled={busy}><legend>비교할 리그</legend>
        <label><input type="radio" name="match-mode" checked={mode === 'pedals'} onChange={() => setMode('pedals')} /><span><b>페달 포함</b><small>페달을 추가하거나 기존 페달을 맞춰요.</small></span></label>
        <label><input type="radio" name="match-mode" checked={mode === 'free'} onChange={() => setMode('free')} /><span><b>자유 비교</b><small>현재 리그와 앰프·마이킹만 바꾼 후보도 비교해요.</small></span></label>
      </fieldset>
      <label htmlFor="ref-url">유튜브 링크</label>
      <div className="tone-link"><input id="ref-url" className="input" type="url" placeholder="https://www.youtube.com/watch?v=…" disabled={busy} value={link} onChange={e => changeLink(e.target.value)} />
        <PasteYoutube disabled={busy} onLink={changeLink} onError={setError} /></div>
      <button className="btn" disabled={busy} onClick={() => void pick(false)}>{file ? basename(file) : '또는 음원 파일 선택…'}</button>
      <label htmlFor="ref-start">솔로 시작 시간 (초)</label>
      <input id="ref-start" className="input" type="number" min="0" max="86400" step="1" disabled={busy} value={start} onChange={e => setStart(e.target.value)} />
      <details><summary>내 기타 원음으로 비교하기 (선택)</summary><p>같은 프레이즈를 녹음한 DI를 넣으면 더 정확해요.</p>
        <button className="btn" disabled={busy} onClick={() => void pick(true)}>{di ? basename(di) : '기타 원음 선택…'}</button></details>
      {preset.referenceTone && <button className="btn" disabled={busy} onClick={() => { commit('레퍼런스 EQ 해제', p => ({ ...p, referenceTone: undefined })); close() }}>현재 EQ 보정 해제</button>}
    </div>}
    <p role="status">{error || (busy ? '음원을 읽고 리그별 연주 소리를 비교하고 있어요.' : !isTauri ? '음원 분석은 RIG 데스크톱 앱에서 사용할 수 있어요.' : '')}</p>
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
