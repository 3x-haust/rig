import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { BUILTIN, LIBRARY, importLocalFile, refStore, fileStore, type AssetRef } from '../audio/library'
import { SOUND_BY_ID, capturesOf, type CatalogPedal } from '../audio/catalog'
import { soundRef } from '../audio/library'
import { client, modelsOf, refFrom, selectTone, t3kEnabled, type Pick } from '../t3k/t3k'
import type { Model, Tone } from '../t3k/types'
import { skinOf } from './Amp'

export type Purpose = 'amp' | 'cab' | 'capture' | 'reverb'

const TITLE: Record<Purpose, string> = {
  amp: '앰프',
  cab: '캐비닛 (IR)',
  capture: '페달 캡처',
  reverb: '리버브 공간 (IR)',
}

const KIND: Record<Purpose, 'nam' | 'ir'> = { amp: 'nam', cab: 'ir', capture: 'nam', reverb: 'ir' }

const GEAR: Record<Purpose, Pick> = { amp: 'amp', cab: 'cab', capture: 'pedal', reverb: 'space' }

function fits(purpose: Purpose, r: AssetRef) {
  if (r.kind !== KIND[purpose]) return false
  if (r.source === 'local') return true
  if (r.source === 'library') {
    if (purpose === 'amp') return r.group === 'amp' || r.group === 'full-rig' || r.group === 'preamp'
    if (purpose === 'capture') return r.group === 'pedal' || r.group === 'preamp'
    if (purpose === 'cab') return r.group === 'cab'
    return r.group === 'reverb'
  }
  if (purpose === 'amp') return r.group === 'amp' || r.group === 'full-rig' || r.group === 'other'
  if (purpose === 'capture') return r.group !== 'amp' || r.source !== 'builtin'
  if (purpose === 'cab') return r.group === 'cab' || r.group === 'other'
  return r.group === 'reverb' || r.group === 'other'
}

type Feed = 'trending' | 'latest' | 'favorites' | 'downloaded'

const FEEDS: [Feed, string][] = [
  ['trending', '요즘 인기'],
  ['latest', '새로 올라온'],
  ['favorites', '내 즐겨찾기'],
  ['downloaded', '받은 것'],
]

function ToneBrowser({ purpose, onChoose }: { purpose: Purpose; onChoose: (r: AssetRef) => void }) {
  const [connected, setConnected] = useState(client.isConnected())
  const [feed, setFeed] = useState<Feed>('trending')
  const [fullRig, setFullRig] = useState(false)
  const [tones, setTones] = useState<Tone[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<{ tone: Tone; models: Model[] | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const gear = purpose === 'amp' && fullRig ? 'amp-cab' : GEAR[purpose]

  useEffect(() => {
    if (!connected) return
    let live = true
    setTones(null)
    setErr(null)
    const g = gear as Tone['gear']
    const run = async () => {
      if (feed === 'trending') return (await client.listTrendingTones({ gear: g })).data
      if (feed === 'latest') return (await client.listLatestTones()).data.filter((t) => t.gear === g)
      if (feed === 'favorites') return (await client.listFavoritedTones({ gear: g, pageSize: 50 })).data
      return (await client.listDownloadedTones({ gear: g, pageSize: 50 })).data
    }
    run()
      .then((d) => live && setTones(d))
      .catch((e) => {
        if (!live) return
        if (!client.isConnected()) setConnected(false)
        setErr(e instanceof Error ? e.message : String(e))
      })
    return () => {
      live = false
    }
  }, [connected, feed, gear])

  const openTone = async (tone: Tone) => {
    setOpen({ tone, models: null })
    try {
      const models = await modelsOf(tone.id)
      setOpen({ tone, models })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setOpen(null)
    }
  }

  const browse = async () => {
    setBusy(true)
    setErr(null)
    const r = await selectTone(gear as Pick)
    setBusy(false)
    if (!r.ok) {
      if (r.error === 'popup_blocked') setErr('팝업이 막혔어요. 주소창에서 팝업을 허용해 주세요.')
      else if (r.error !== 'canceled') setErr(r.error)
      return
    }
    client.setTokens(r.tokens)
    setConnected(true)
    if (r.toneId) {
      const tone = await client.getTone(r.toneId)
      await openTone(tone)
    }
  }

  const choose = async (tone: Tone, m: Model) => {
    const ref = refFrom(tone, m)
    await refStore.put(ref)
    onChoose(ref)
  }

  if (!t3kEnabled) {
    return (
      <div className="t3k-off">
        <p>TONE3000 연결 키가 아직 없어요.</p>
        <p className="dim">키가 들어가면 TONE3000에 올라온 앰프·페달·캐비닛 캡처를 여기서 바로 고를 수 있어요.</p>
      </div>
    )
  }

  return (
    <div className="t3k">
      <div className="t3k-top">
        <button className="btn primary" onClick={browse} disabled={busy}>
          {busy ? 'TONE3000 창에서 고르는 중…' : 'TONE3000에서 검색해서 고르기'}
        </button>
        {purpose === 'amp' && (
          <label className="check">
            <input type="checkbox" checked={fullRig} onChange={(e) => setFullRig(e.target.checked)} />
            앰프+캐비닛 통째 캡처
          </label>
        )}
        {connected && (
          <button
            className="btn ghost small"
            onClick={() => {
              client.clearTokens()
              setConnected(false)
            }}
          >
            연결 끊기
          </button>
        )}
      </div>
      {err && <div className="err">{err}</div>}
      {connected ? (
        <>
          <div className="tabs small">
            {FEEDS.map(([id, label]) => (
              <button key={id} className={feed === id ? 'on' : ''} onClick={() => setFeed(id)}>
                {label}
              </button>
            ))}
          </div>
          {open ? (
            <div className="tone-open">
              <button className="btn ghost small" onClick={() => setOpen(null)}>
                ← 목록
              </button>
              <div className="tone-head">
                {open.tone.images?.[0] && <img src={open.tone.images[0]} alt="" />}
                <div>
                  <div className="tone-title">{open.tone.title}</div>
                  <div className="dim">
                    {open.tone.makes?.map((m) => m.name).join(' · ')} — {open.tone.user?.username}
                  </div>
                  <a href={open.tone.url} target="_blank" rel="noreferrer" className="dim link">
                    TONE3000에서 보기 ↗
                  </a>
                </div>
              </div>
              {open.models === null ? (
                <div className="dim">모델 목록 불러오는 중…</div>
              ) : open.models.length === 0 ? (
                <div className="dim">이 톤엔 여기서 쓸 수 있는 파일이 없어요.</div>
              ) : (
                <ul className="asset-list">
                  {open.models.map((m) => (
                    <li key={m.id}>
                      <button className="asset-row" onClick={() => choose(open.tone, m)}>
                        <span className="asset-name">{m.name}</span>
                        <span className="dim">{m.architecture_version ? `A${m.architecture_version} · ${m.size}` : 'IR'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : tones === null ? (
            <div className="dim">불러오는 중…</div>
          ) : tones.length === 0 ? (
            <div className="dim">아직 없어요.</div>
          ) : (
            <ul className="tone-list">
              {tones.map((t) => (
                <li key={t.id}>
                  <button className="tone-row" onClick={() => openTone(t)}>
                    {t.images?.[0] ? <img src={t.images[0]} alt="" /> : <span className="tone-ph" />}
                    <span className="tone-meta">
                      <span className="tone-title">{t.title}</span>
                      <span className="dim">
                        {t.makes?.map((m) => m.name).join(' · ') || t.gear} · {t.user?.username} · ↓{t.downloads_count}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="dim">처음 한 번은 TONE3000 계정으로 로그인해요. 그 뒤로는 여기서 인기·즐겨찾기 목록도 바로 보여요.</p>
      )}
    </div>
  )
}

const GROUP_LABEL: Record<string, string> = { amp: '앰프', 'full-rig': '앰프+캐비닛', preamp: '프리앰프', pedal: '페달', cab: '캐비닛', reverb: '공간' }

const shortLicense = (l?: string) => {
  if (!l) return ''
  if (l.startsWith('LicenseRef-Voxengo')) return 'Voxengo'
  if (/NC/.test(l)) return `${l.replace(/ \(.*\)$/, '')} · 비상업`
  return l.replace(/ \(.*\)$/, '')
}

function LibraryBrowser({ purpose, current, onChoose }: { purpose: Purpose; current?: string; onChoose: (r: AssetRef) => void }) {
  const all = useMemo(() => LIBRARY.filter((r) => fits(purpose, r)), [purpose])
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const [inst, setInst] = useState('')
  const [fmt, setFmt] = useState('')
  const [brand, setBrand] = useState('')
  const dq = useDeferredValue(q)
  const groups = [...new Set(all.map((r) => r.group ?? ''))].filter(Boolean)
  const formats = [...new Set(all.map((r) => r.format ?? ''))].filter(Boolean)
  const brands = [...new Set(all.map((r) => r.maker ?? ''))].filter(Boolean).sort((a, b) => a.localeCompare(b))
  const hasBass = all.some((r) => r.instrument === 'bass')
  const list = all.filter((r) => {
    if (group && r.group !== group) return false
    if (inst && r.instrument !== inst) return false
    if (fmt && r.format !== fmt) return false
    if (brand && r.maker !== brand) return false
    const words = dq.toLowerCase().split(/\s+/).filter(Boolean)
    const hay = `${r.maker ?? ''} ${r.name} ${r.author ?? ''} ${r.format ?? ''}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  return (
    <div className="lib">
      <div className="lib-filters">
        <input className="shop-search" placeholder="찾기 (브랜드, 모델, 만든 사람)" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="shop-select" value={brand} onChange={(e) => setBrand(e.target.value)} aria-label="브랜드">
          <option value="">모든 브랜드</option>
          {brands.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
      </div>
      <div className="chips">
        {groups.length > 1 && (
          <span className="chip-group">
            {[['', '전체'], ...groups.map((g) => [g, GROUP_LABEL[g] ?? g])].map(([id, label]) => (
              <button key={`g${id}`} className={group === id ? 'on' : ''} onClick={() => setGroup(id)}>
                {label}
              </button>
            ))}
          </span>
        )}
        {hasBass && (
          <span className="chip-group">
            {[
              ['', '기타·베이스'],
              ['guitar', '기타'],
              ['bass', '베이스'],
            ].map(([id, label]) => (
              <button key={`i${id}`} className={inst === id ? 'on' : ''} onClick={() => setInst(id)}>
                {label}
              </button>
            ))}
          </span>
        )}
        {formats.length > 1 && (
          <span className="chip-group">
            {[['', '모든 형식'], ...formats.map((f) => [f, f])].map(([id, label]) => (
              <button key={`f${id}`} className={fmt === id ? 'on' : ''} onClick={() => setFmt(id)}>
                {label}
              </button>
            ))}
          </span>
        )}
      </div>
      <div className="dim lib-count">{list.length}개</div>
      <ul className="asset-list">
        {list.map((r) => (
          <li key={r.id}>
            {r.manual ? (
              <a className="asset-row lib-row" href={r.sourceUrl ?? r.url} target="_blank" rel="noreferrer">
                <span className="asset-maker">{r.maker ?? r.author}</span>
                <span className="asset-name">
                  {r.name}
                  <span className="lib-meta">직접 받아서 아래에 끌어 놓기 · {r.license}</span>
                </span>
                <span className="fmt">받으러 가기 ↗</span>
              </a>
            ) : (
              <button className={`asset-row lib-row${r.id === current ? ' on' : ''}`} onClick={() => onChoose(r)}>
                <span className="asset-maker">{r.maker ?? '—'}</span>
                <span className="asset-name">
                  {r.name}
                  <span className="lib-meta">
                    {r.author} · {shortLicense(r.license)}
                    {r.conditioning?.length ? ` · 노브 ${r.conditioning.join(', ').toUpperCase()}` : ''}
                  </span>
                </span>
                <span className="fmt">{r.format}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Picker({
  purpose,
  current,
  userRefs,
  onChoose,
  onClose,
  onLibraryChange,
  pedal,
  dspLabel,
}: {
  purpose: Purpose
  pedal?: CatalogPedal
  dspLabel?: string
  current?: string
  userRefs: AssetRef[]
  onChoose: (r: AssetRef | null) => void
  onClose: () => void
  onLibraryChange: () => void
}) {
  const [tab, setTab] = useState<'lib' | 'mine' | 't3k'>(pedal ? 'mine' : purpose === 'amp' ? 'mine' : 'lib')
  const [err, setErr] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const builtin = BUILTIN.filter((r) => fits(purpose, r) && (purpose !== 'capture'))
  const mine = userRefs.filter((r) => fits(purpose, r)).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const importFiles = async (files: FileList | File[]) => {
    setErr(null)
    let last: AssetRef | null = null
    for (const f of Array.from(files)) {
      try {
        const r = await importLocalFile(f)
        if (purpose === 'reverb' && r.kind === 'ir') {
          r.group = 'reverb'
          await refStore.put(r)
        }
        if ((purpose === 'capture' || pedal) && r.kind === 'nam') {
          r.group = 'pedal'
          await refStore.put(r)
        }
        last = r
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e))
      }
    }
    onLibraryChange()
    if (last && (last.kind === KIND[purpose] || pedal)) onChoose(last)
  }

  const row = (r: AssetRef) => {
    const skin = skinOf(r.maker)
    return (
      <li key={r.id}>
        <button className={`asset-row${r.id === current ? ' on' : ''}`} onClick={() => onChoose(r)}>
          <span className={`asset-maker logo-${skin.logoFont}`}>{r.maker ?? (r.source === 'local' ? '내 파일' : 'TONE3000')}</span>
          <span className="asset-name">{r.name}</span>
          <span className="dim">{r.source === 'tone3000' ? `TONE3000 · ${r.author ?? ''}` : r.source === 'local' ? '내 파일' : r.group === 'full-rig' ? '앰프+캐비닛' : ''}</span>
        </button>
        {r.source !== 'builtin' && (
          <button
            className="asset-del"
            title="라이브러리에서 지우기"
            onClick={async () => {
              await refStore.del(r.id)
              await fileStore.del(r.id)
              onLibraryChange()
            }}
          >
            ×
          </button>
        )}
      </li>
    )
  }

  const own = pedal ? capturesOf(pedal).map(soundRef) : []
  const altSound = pedal?.alt ? SOUND_BY_ID.get(pedal.alt) : undefined
  const alt = !own.length && pedal?.alt ? (altSound ? soundRef(altSound) : BUILTIN.find((r) => r.id === pedal.alt)) : undefined

  return (
    <div className="sheet-back" onClick={onClose}>
      <div
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault()
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          void importFiles(e.dataTransfer.files)
        }}
      >
        <div className="sheet-head">
          <h2>{pedal ? `${pedal.brand} ${pedal.name} 소리` : `${TITLE[purpose]} 고르기`}</h2>
          <button className="btn ghost" onClick={onClose} aria-label="닫기">
            닫기
          </button>
        </div>
        <div className="tabs">
          <button className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>
            {pedal ? (pedal.kind === 'amp' ? '이 앰프' : '이 페달') : '기본 · 내 파일'}
          </button>
          <button className={tab === 'lib' ? 'on' : ''} onClick={() => setTab('lib')}>
            라이브러리
          </button>
          <button className={tab === 't3k' ? 'on' : ''} onClick={() => setTab('t3k')}>
            TONE3000
          </button>
        </div>
        {tab === 'mine' && (
          <div className="sheet-body">
            {pedal && (
              <>
                <ul className="asset-list">
                  <li>
                    <button className={`asset-row lib-row${!current ? ' on' : ''}`} onClick={() => onChoose(null)}>
                      <span className="asset-maker">회로</span>
                      <span className="asset-name">
                        {dspLabel ?? '회로를 본뜬 소리'}
                        <span className="lib-meta">노브가 전부 움직여요 · 바로 켜져요</span>
                      </span>
                      <span className="fmt">DSP</span>
                    </button>
                  </li>
                  {own.map((r) => (
                    <li key={r.id}>
                      <button className={`asset-row lib-row${r.id === current ? ' on' : ''}`} onClick={() => onChoose(r)}>
                        <span className="asset-maker">실제 캡처</span>
                        <span className="asset-name">
                          {r.name}
                          <span className="lib-meta">
                            {r.author} · {r.license}
                            {r.conditioning?.length ? ` · 노브 ${r.conditioning.join(', ').toUpperCase()} 움직임` : ' · 찍은 설정 그대로'}
                          </span>
                        </span>
                        <span className="fmt">{r.format}</span>
                      </button>
                    </li>
                  ))}
                  {alt && (
                    <li>
                      <button className={`asset-row lib-row${alt.id === current ? ' on' : ''}`} onClick={() => onChoose(alt)}>
                        <span className="asset-maker">비슷한 소리</span>
                        <span className="asset-name">
                          {alt.maker ? `${alt.maker} ` : ''}
                          {alt.name}
                          <span className="lib-meta">이 앰프 캡처가 아직 없어서 같은 계열 앰프 캡처를 써요</span>
                        </span>
                        <span className="fmt">{alt.format ?? 'NAM'}</span>
                      </button>
                    </li>
                  )}
                </ul>
                {own.length === 0 && !alt && <p className="dim">이 페달은 아직 실제 캡처가 없어요. 라이브러리·TONE3000에서 비슷한 캡처를 고르거나 파일을 넣을 수 있어요.</p>}
              </>
            )}
            {builtin.length > 0 && !pedal && (
              <>
                <h3>기본 장비</h3>
                <ul className="asset-list">{builtin.map(row)}</ul>
              </>
            )}
            <h3>내 파일</h3>
            {mine.length ? <ul className="asset-list">{mine.map(row)}</ul> : <p className="dim">넣은 파일과 TONE3000에서 고른 것이 여기 쌓여요.</p>}
            <div className="drop-zone" onClick={() => fileRef.current?.click()}>
              <b>＋ {KIND[purpose] === 'nam' ? '.nam · .json' : '.wav'} 파일 넣기</b>
              <span className="dim">여기로 끌어 놓거나 눌러서 고르기 · {KIND[purpose] === 'nam' ? 'NAM · AIDA-X · Proteus 모델' : '캐비닛·공간 IR (wav)'} · 이 브라우저에만 저장돼요</span>
              <input
                ref={fileRef}
                type="file"
                hidden
                multiple
                accept={KIND[purpose] === 'nam' ? '.nam,.json,.aidax' : '.wav,audio/wav'}
                onChange={(e) => e.target.files && importFiles(e.target.files)}
              />
            </div>
            {err && <div className="err">{err}</div>}
            {purpose === 'cab' && (
              <button className="btn ghost small" onClick={() => onChoose(null)}>
                캐비닛 비우기
              </button>
            )}
          </div>
        )}
        {tab === 'lib' && (
          <div className="sheet-body">
            <LibraryBrowser purpose={purpose} current={current} onChoose={onChoose} />
          </div>
        )}
        {tab === 't3k' && (
          <div className="sheet-body">
            <ToneBrowser
              purpose={purpose}
              onChoose={(r) => {
                onLibraryChange()
                onChoose(r)
              }}
            />
          </div>
        )}
      </div>
    </div>
  )
}
