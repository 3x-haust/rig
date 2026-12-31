import { T3K_KEY } from '../t3k/config'
import { useEffect, useMemo, useState } from 'react'
import { GEAR_CREDITS, PHOTO_CREDIT, SOUNDS } from '../gear/catalog'
import licenses from '../data/licenses.json'
import { openExternal } from '../app/t3k'
import t3kLogo from '../t3k/logo/tone3000.svg'

const ALL = [
  ['photos', '장비 사진'],
  ['sounds', '소리 파일'],
  ['t3k', 'TONE3000'],
  ['oss', '오픈소스'],
  ['tm', '상표 고지'],
] as const

type Id = (typeof ALL)[number][0]
const SECTIONS = ALL.filter(([id]) => T3K_KEY || id !== 't3k')

function Link({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <button className="link" onClick={() => void openExternal(href)}>
      {children}
    </button>
  )
}

export function Credits() {
  const [tab, setTab] = useState<Id>('photos')
  const [q, setQ] = useState('')
  useEffect(() => {
    document.title = '만든 사람들·라이선스'
  }, [])
  const ql = q.trim().toLowerCase()

  const groups = useMemo(() => {
    const m = new Map<string, { attribution: string; license: string; count: number; source: string; nc: boolean }>()
    for (const s of SOUNDS) {
      const g = m.get(s.attribution)
      if (g) g.count++
      else m.set(s.attribution, { attribution: s.attribution, license: s.license, count: 1, source: s.sourceUrl, nc: !s.redistributable })
    }
    return [...m.values()].sort((a, b) => b.count - a.count)
  }, [])

  const hit = (...xs: string[]) => !ql || xs.some((x) => x.toLowerCase().includes(ql))

  let body: React.ReactNode
  if (tab === 'photos')
    body = (
      <>
        <h3>페달 사진</h3>
        <p>
          {PHOTO_CREDIT} 사진은 <Link href="https://www.pedalplayground.com">Pedal Playground</Link> 모음에서 가져왔고, 제품 사진의 권리는 각 제조사에 있어요.
        </p>
        <h3>앰프 · 캐비닛 사진</h3>
        <p>각 제조사 제품 사진이에요. 권리는 각 제조사에 있어요.</p>
        <p className="dim">{GEAR_CREDITS.filter((g) => hit(g)).join(' · ')}</p>
      </>
    )
  else if (tab === 'sounds')
    body = (
      <>
        <p className="dim">
          라이브러리 소리 파일 {SOUNDS.length}개. 목록은 <Link href="https://github.com/3x-haust/rig-library">rig-library</Link>에 있어요. 비상업 라이선스 파일은 원래 주소에서 바로 받아 와요. 샘플 연주는{' '}
          <Link href="https://github.com/tone-3000/neural-amp-modeler-wasm">TONE3000 neural-amp-modeler-wasm</Link> 예제 파일이에요. 그랜드 피아노는 Alexander Holm의{' '}
          <Link href="https://github.com/sfzinstruments/SalamanderGrandPiano">Salamander Grand Piano</Link>를 줄여서 담은 것이에요(<Link href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</Link>).
        </p>
        <ul className="credit-list">
          {groups
            .filter((g) => hit(g.attribution, g.license))
            .map((g) => (
              <li key={g.attribution}>
                <Link href={g.source}>{g.attribution}</Link>
                <span className="faint">
                  {g.license.startsWith('LicenseRef-Voxengo') ? 'Voxengo 무료 IR (무료로만 배포, 수정 금지)' : g.license}
                  {g.nc ? ' · 비상업' : ''} · {g.count}개
                </span>
              </li>
            ))}
        </ul>
      </>
    )
  else if (tab === 't3k')
    body = (
      <>
        <img src={t3kLogo} alt="Powered by TONE3000" className="t3k-logo big" />
        <p>
          TONE3000에서 고른 캡처는 내 로그인으로 그때그때 받아 와요. 각 톤은 만든 사람의 것이고, 블록 소리 칩에 만든 사람 이름과 링크를 그대로 보여 줘요. Powered by <Link href="https://www.tone3000.com">TONE3000</Link>.
        </p>
      </>
    )
  else if (tab === 'oss')
    body = (
      <>
        <p className="dim">이 앱이 쓰는 오픈소스 라이브러리예요. 각 라이선스를 따라요.</p>
        <h3>JavaScript</h3>
        <ul className="credit-list">
          {licenses.npm
            .filter((l) => hit(l.name, l.license))
            .map((l) => (
              <li key={l.name}>
                <span>
                  {l.name} <span className="faint num">{l.version}</span>
                </span>
                <span className="faint">{l.license}</span>
              </li>
            ))}
        </ul>
        <h3>Rust</h3>
        <ul className="credit-list">
          {licenses.cargo
            .filter((l) => hit(l.name, l.license))
            .map((l) => (
              <li key={l.name + l.version}>
                <span>
                  {l.name} <span className="faint num">{l.version}</span>
                </span>
                <span className="faint">{l.license}</span>
              </li>
            ))}
        </ul>
      </>
    )
  else body = <p>제품 이름은 각 회사의 상표이고, 이 앱은 그 회사들과 관계없어요. 사진과 이름은 소리를 고르는 데 도움이 되도록 쓰는 것이에요.</p>

  return (
    <div className="credits">
      <div className="credits-side">
        <input className="field" type="search" placeholder="이름 또는 프로젝트 찾기" value={q} onChange={(e) => setQ(e.target.value)} aria-label="만든 사람들 찾기" />
        <div role="tablist" aria-orientation="vertical" aria-label="크레딧 분류" className="credits-tabs" onKeyDown={e => {
          const i = SECTIONS.findIndex(s => s[0] === tab)
          const next = e.key === 'ArrowDown' ? (i + 1) % SECTIONS.length : e.key === 'ArrowUp' ? (i + SECTIONS.length - 1) % SECTIONS.length : -1
          if (next >= 0) { e.preventDefault(); setTab(SECTIONS[next][0]); document.getElementById('credit-' + SECTIONS[next][0])?.focus() }
        }}>
          {SECTIONS.map(([id, label]) => (
            <button key={id} id={'credit-' + id} role="tab" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="credits-body" role="tabpanel" aria-label={SECTIONS.find(s => s[0] === tab)?.[1]}>
        <h1 className="window-section-title">{SECTIONS.find(s => s[0] === tab)?.[1]}</h1>
        {body}
      </div>
    </div>
  )
}
