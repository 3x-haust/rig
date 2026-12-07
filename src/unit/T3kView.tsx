import { useEffect, useRef, useState } from 'react'
import { PEDAL_BY_ID, ensureGear, loadRows, type GearRow } from '../audio/catalog'
import { client, flowError, modelsOf, selectTone, t3kEnabled } from '../t3k/t3k'
import { exportLinks, linkFromTone, parseImport, removeLink, saveLink, useLinks, type T3kLink } from '../t3k/links'
import { matchTone, prepareMatch, type Match } from '../t3k/match'
import type { Tone, User } from '../t3k/types'
import { instrumentOf } from '../audio/taxonomy'
import logo from '../t3k/logo/tone3000.svg'
import mark from '../t3k/logo/t3k-mark.svg'

async function allPages(fetchPage: (page: number) => Promise<{ data: Tone[]; total_pages: number }>, max = 10) {
  const out: Tone[] = []
  for (let page = 1; page <= max; page++) {
    const r = await fetchPage(page)
    out.push(...r.data)
    if (page >= r.total_pages) break
  }
  return out
}

export function T3kView({ onUse, onClose }: { onUse: (gearId: string, link: T3kLink) => void; onClose: () => void }) {
  const links = useLinks()
  const [connected, setConnected] = useState(client.isConnected())
  const [rows, setRows] = useState<Map<string, GearRow>>(new Map())
  useEffect(() => {
    let live = true
    void loadRows().then((r) => live && setRows(new Map(r.map((x) => [x.id, x]))))
    return () => {
      live = false
    }
  }, [])
  const [user, setUser] = useState<User | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [found, setFound] = useState<(Match & { ok: boolean })[] | null>(null)
  const [checked, setChecked] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!connected) return setUser(null)
    client
      .getUser()
      .then(setUser)
      .catch(() => setConnected(client.isConnected()))
  }, [connected])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target as HTMLElement).closest('input') && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const link = async (gearId: string, tone: Tone) => {
    const models = await modelsOf(tone.id)
    if (!models.length) throw new Error(`${tone.title}: 쓸 수 있는 NAM 모델이 없어요`)
    await ensureGear([gearId])
    const p = PEDAL_BY_ID.get(gearId)
    const inst = p ? instrumentOf(p) : undefined
    const l = linkFromTone(gearId, tone, models, inst === 'bass' ? 'bass' : 'guitar')
    await saveLink(l)
    return l
  }

  const signIn = async () => {
    setErr('')
    setBusy('TONE3000 창에서 로그인하고 페달 톤을 하나 골라 주세요')
    const r = await selectTone('pedal')
    setBusy('')
    if (!r.ok) return setErr(flowError(r.error))
    setConnected(true)
    if (r.toneId) {
      const tone = await client.getTone(r.toneId)
      await prepareMatch()
      const m = matchTone(tone)
      setFound(m ? [{ ...m, ok: true }] : [])
      if (!m) setErr(`'${tone.title}'에 맞는 페달을 못 찾았어요. 블록 화면의 'TONE3000에서 고르기'로 직접 연결할 수 있어요.`)
    }
  }

  const scan = async () => {
    setErr('')
    setBusy('즐겨찾기 · 받은 톤 읽는 중')
    try {
      const fav = await allPages((page) => client.listFavoritedTones({ gear: 'pedal', page, pageSize: 100 } as Parameters<typeof client.listFavoritedTones>[0]))
      const down = await allPages((page) => client.listDownloadedTones({ gear: 'pedal', page, pageSize: 100 } as Parameters<typeof client.listDownloadedTones>[0]))
      setChecked(new Set([...fav, ...down].map((t) => t.id)).size)
      await prepareMatch()
      const seen = new Set<number>()
      const best = new Map<string, Match>()
      for (const t of [...fav, ...down]) {
        if (seen.has(t.id)) continue
        seen.add(t.id)
        const m = matchTone(t)
        if (!m) continue
        const prev = best.get(m.pedal.id)
        if (!prev || m.score > prev.score) best.set(m.pedal.id, m)
      }
      setFound([...best.values()].sort((a, b) => a.pedal.brand.localeCompare(b.pedal.brand)).map((m) => ({ ...m, ok: !links.has(m.pedal.id) })))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setConnected(client.isConnected())
    }
    setBusy('')
  }

  const confirm = async () => {
    if (!found) return
    setErr('')
    const todo = found.filter((f) => f.ok)
    let n = 0
    for (const f of todo) {
      setBusy(`연결하는 중 ${++n}/${todo.length}`)
      try {
        await link(f.pedal.id, f.tone)
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e))
      }
    }
    setBusy('')
    setFound(null)
  }

  const doImport = async (file: File) => {
    setErr('')
    try {
      const list = parseImport(await file.text())
      let n = 0
      for (const l of list) {
        setBusy(`가져오는 중 ${++n}/${list.length}`)
        const tone = await client.getTone(l.toneId)
        await link(l.gearId, tone)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
    setBusy('')
  }

  const doExport = () => {
    const blob = new Blob([exportLinks()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'rig-tone3000-links.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const list = [...links.values()].sort((a, b) => b.linkedAt - a.linkedAt)

  return (
    <div className="tk">
      <div className="tk-side">
        <img className="tk-logo" src={logo} alt="TONE3000" />
        <p>RIG는 TONE3000과 연결돼 있어요. 사람들이 실제 장비를 찍은 캡처를 내 블록 소리로 바로 쓸 수 있어요.</p>
        <a className="tk-link" href="https://www.tone3000.com" target="_blank" rel="noreferrer">
          tone3000.com
        </a>
        {!t3kEnabled ? (
          <p className="dim">이 빌드엔 TONE3000 키가 없어요.</p>
        ) : connected ? (
          <div className="tk-user">
            {user?.avatar_url ? <img src={user.avatar_url} alt="" /> : <span className="tk-ava" />}
            <span>
              <b>{user?.username ?? '로그인됨'}</b>
              <small>이 브라우저에만 로그인돼 있어요</small>
            </span>
            <button
              className="lcd-btn"
              onClick={() => {
                client.clearTokens()
                setConnected(false)
              }}
            >
              로그아웃
            </button>
          </div>
        ) : (
          <button className="lcd-btn big" onClick={signIn} disabled={Boolean(busy)}>
            <img src={mark} alt="" />
            TONE3000 로그인
          </button>
        )}
        <div className="tk-how">
          <b>쓰는 법</b>
          <span>1. 블록 화면에서 ‘TONE3000에서 고르기’ → 고른 톤이 그 장비의 기본 소리가 돼요</span>
          <span>2. TONE3000에서 즐겨찾기한 톤은 아래 ‘짝 찾기’로 한 번에 연결해요</span>
          <span>3. 모델 이름에 노브 값(Gain 3 · 6 · 9)이 있으면 노브 위치로 모델이 바뀌어요</span>
          <span className="dim">파일은 내 로그인으로 그때그때 받아서 이 화면에서만 써요. 따로 저장하거나 나누지 않아요.</span>
        </div>
        <button className="lcd-btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <div className="tk-main">
        <div className="tk-bar">
          <span className="tk-title">연결된 장비 {list.length}</span>
          <button className="lcd-btn" onClick={scan} disabled={!connected || Boolean(busy)}>
            즐겨찾기 · 받은 톤에서 짝 찾기
          </button>
          <button className="lcd-btn" onClick={doExport} disabled={!list.length}>
            내보내기
          </button>
          <button className="lcd-btn" onClick={() => fileRef.current?.click()} disabled={!connected || Boolean(busy)}>
            가져오기
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && void doImport(e.target.files[0])} />
        </div>
        {busy && <div className="tk-busy">{busy}…</div>}
        {err && <div className="lcd-err">{err}</div>}
        {found ? (
          <div className="tk-found">
            <div className="tk-found-head">
              {found.length ? `톤 ${checked || found.length}개 중 ${found.length}개가 장비와 맞아요. 맞는 것만 체크하고 연결하세요.` : `톤 ${checked}개를 봤는데 맞는 장비가 없어요.`}
            </div>
            <ul className="tk-rows">
              {found.map((f, i) => (
                <li key={f.tone.id}>
                  <label className={f.ok ? 'on' : ''}>
                    <input type="checkbox" checked={f.ok} onChange={() => setFound(found.map((x, j) => (j === i ? { ...x, ok: !x.ok } : x)))} />
                    <i className="lcd-check" />
                    <span className="tk-tone">
                      {f.tone.images?.[0] ? <img src={f.tone.images[0]} alt="" /> : <span className="tk-ava" />}
                      <span>
                        {f.tone.title}
                        <small>
                          {f.tone.user?.username} · {f.tone.license}
                        </small>
                      </span>
                    </span>
                    <span className="tk-arrow">→</span>
                    <span className="tk-gear">
                      <small>{f.pedal.brand}</small>
                      {f.pedal.name}
                      {links.has(f.pedal.id) && <small className="warn"> 이미 연결됨 · 바꿔요</small>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="tk-found-keys">
              <button className="lcd-btn" onClick={() => setFound(null)}>
                취소
              </button>
              <button className="lcd-btn hot" onClick={confirm} disabled={!found.some((f) => f.ok) || Boolean(busy)}>
                {found.filter((f) => f.ok).length}개 연결
              </button>
            </div>
          </div>
        ) : list.length ? (
          <ul className="tk-rows">
            {list.map((l) => {
              const p = rows.get(l.gearId)
              return (
                <li key={l.gearId}>
                  <div className="tk-linked">
                    <span className="tk-gear">
                      <small>{p?.brand ?? l.gear}</small>
                      {p?.name ?? l.gearId}
                    </span>
                    <span className="tk-arrow">←</span>
                    <span className="tk-tone">
                      {l.image ? <img src={l.image} alt="" /> : <span className="tk-ava" />}
                      <span>
                        <a href={l.url} target="_blank" rel="noreferrer">
                          {l.title}
                        </a>
                        <small>
                          <a href={l.creatorUrl} target="_blank" rel="noreferrer">
                            {l.creator}
                          </a>{' '}
                          · 모델 {l.models.length}개{l.license ? ` · ${l.license}` : ''}
                        </small>
                      </span>
                    </span>
                    <button className="lcd-btn" onClick={() => onUse(l.gearId, l)} disabled={!p}>
                      블록으로 넣기
                    </button>
                    <button className="lcd-btn" onClick={() => void removeLink(l.gearId)}>
                      끊기
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="tk-empty">
            <p>아직 연결된 장비가 없어요.</p>
            <p className="dim">로그인한 뒤 블록을 고르고 ‘TONE3000에서 고르기’를 누르거나, TONE3000에서 즐겨찾기한 톤으로 짝을 찾아보세요.</p>
          </div>
        )}
      </div>
    </div>
  )
}
