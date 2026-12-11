import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { currentPreset, getState, setUi, useApp } from '../app/store'
import { commit } from '../app/edit'
import { select, toast } from '../app/actions'
import { rigChoices, type MatchMode } from '../engine/rigChoices'
import { ToneResult, type ToneProposal } from './ToneResult'
import { call } from '../engine/bridge'
import { PasteYoutube } from './PasteYoutube'
import { Row, ToolPage } from './ToolPage'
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
  const status = error || (busy ? '음원을 읽고 후보 리그를 하나씩 연주해 비교하고 있어요' : !isTauri ? '음원 분석은 데스크톱 앱에서만 돼요' : '')
  return <ToolPage title="톤 맞추기" onClose={close} sub={proposal ? `${proposal.count}개 후보 중 가장 가까운 리그` : '레퍼런스 솔로 12초와 리그 후보를 비교해요'} foot={<>
    <span className={`tool-status${error ? ' err' : ''}`} role="status">{status}</span>
    <span className="grow" />
    {proposal && <button className="btn" onClick={() => setProposal(null)}>다시 비교</button>}
    <button className="btn primary" disabled={!valid || busy || !isTauri} onClick={proposal ? apply : () => void match()}>
      {proposal ? '이 리그 적용' : busy ? '비교 중…' : '비교하기'}
    </button>
  </>}>
    {proposal ? <ToneResult proposal={proposal} /> : <>
      <section className="tool-sec" aria-label="레퍼런스">
        <Row label="유튜브 링크">
          <input id="ref-url" className="field grow" type="url" placeholder="https://youtu.be/…" spellCheck={false} disabled={busy} value={link} onChange={e => changeLink(e.target.value)} />
          <PasteYoutube disabled={busy} onLink={changeLink} onError={setError} />
        </Row>
        <Row label="음원 파일">
          <button className="btn" disabled={busy} onClick={() => void pick(false)}>파일 열기…</button>
          {file && <span className="tool-file">{basename(file)}</span>}
        </Row>
        <Row label="솔로 시작" hint="초부터 12초를 들어요">
          <input id="ref-start" className="field num" type="number" min="0" max="86400" step="1" disabled={busy} value={start} onChange={e => setStart(e.target.value)} />
        </Row>
      </section>
      <section className="tool-sec" aria-label="비교할 후보">
        <Row label="비교할 후보">
          <div className="seg" role="radiogroup" aria-label="비교할 후보">
            <button role="radio" aria-checked={mode === 'pedals'} disabled={busy} onClick={() => setMode('pedals')}>페달 조합만</button>
            <button role="radio" aria-checked={mode === 'free'} disabled={busy} onClick={() => setMode('free')}>앰프·마이킹 포함</button>
          </div>
        </Row>
        <Row label="내 기타 원음" hint="같은 프레이즈를 녹음한 DI가 있으면 더 정확해요">
          <button className="btn" disabled={busy} onClick={() => void pick(true)}>{di ? '바꾸기…' : 'DI 열기…'}</button>
          {di && <span className="tool-file">{basename(di)}</span>}
        </Row>
        {preset.referenceTone && <Row label="EQ 보정">
          <span className="tool-hint">이 프리셋에 레퍼런스 EQ가 걸려 있어요</span>
          <button className="btn small" disabled={busy} onClick={() => { commit('레퍼런스 EQ 해제', p => ({ ...p, referenceTone: undefined })); close() }}>해제</button>
        </Row>}
      </section>
    </>}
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
