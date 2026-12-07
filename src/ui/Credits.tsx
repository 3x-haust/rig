import { useEffect, useMemo } from 'react'
import { GEAR_CREDITS, PHOTO_CREDIT, SOUNDS } from '../audio/catalog'

export function Credits({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const groups = useMemo(() => {
    const m = new Map<string, { attribution: string; license: string; count: number; source: string; nc: boolean }>()
    for (const s of SOUNDS) {
      const key = s.attribution
      const g = m.get(key)
      if (g) g.count++
      else m.set(key, { attribution: s.attribution, license: s.license, count: 1, source: s.sourceUrl, nc: !s.redistributable })
    }
    return [...m.values()].sort((a, b) => b.count - a.count)
  }, [])

  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet wide credits" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>만든 사람들</h2>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="sheet-body">
          <h3>페달 사진</h3>
          <p>
            {PHOTO_CREDIT} 사진은{' '}
            <a href="https://www.pedalplayground.com" target="_blank" rel="noreferrer">
              Pedal Playground
            </a>{' '}
            모음에서 가져왔고, 제품 사진의 권리는 각 제조사에 있어요.
          </p>
          <h3>앰프 · 캐비닛 사진</h3>
          <p>각 제조사 제품 사진이에요. 권리는 각 제조사에 있어요.</p>
          <p className="dim small-text">{GEAR_CREDITS.join(' · ')}</p>
          <h3>소리 엔진</h3>
          <p>
            <a href="https://github.com/3x-haust/rig-engine" target="_blank" rel="noreferrer">
              rig-engine
            </a>{' '}
            (MIT) — NeuralAmpModelerCore (MIT, Steven Atkinson), RTNeural (BSD-3-Clause, Jatin Chowdhury), Eigen (MPL-2.0), nlohmann/json (MIT). AIDA-X · Proteus
            파일 형식을 읽어요.
          </p>
          <h3>기본 앰프 · 캐비닛 · 샘플 연주</h3>
          <p>
            <a href="https://github.com/tone-3000/neural-amp-modeler-wasm" target="_blank" rel="noreferrer">
              TONE3000 neural-amp-modeler-wasm
            </a>{' '}
            예제 파일. TONE3000에서 고른 파일은 각 톤 페이지의 라이선스를 따라요.
          </p>
          <h3>라이브러리 소리 파일 ({SOUNDS.length}개)</h3>
          <p className="dim">
            목록은{' '}
            <a href="https://github.com/3x-haust/rig-library" target="_blank" rel="noreferrer">
              rig-library
            </a>
            에 있어요. 비상업 라이선스 파일은 원래 주소에서 바로 받아 와요.
          </p>
          <ul className="credit-list">
            {groups.map((g) => (
              <li key={g.attribution}>
                <span className="credit-who">{g.attribution}</span>
                <span className="credit-lic">
                  {g.license.startsWith('LicenseRef-Voxengo') ? 'Voxengo 무료 IR (무료로만 배포, 수정 금지)' : g.license}
                  {g.nc ? ' · 비상업' : ''} · {g.count}개
                </span>
              </li>
            ))}
          </ul>
          <h3>TONE3000</h3>
          <p>
            TONE3000에서 고른 캡처는 내 로그인으로 그때그때 받아 와요. 각 톤은 만든 사람의 것이고, 블록 화면에 이름과 링크, 라이선스를 그대로 보여 줘요. Powered by{' '}
            <a href="https://www.tone3000.com" target="_blank" rel="noreferrer">
              TONE3000
            </a>
            .
          </p>
          <h3>화면 글꼴</h3>
          <p>
            <a href="https://github.com/quiple/galmuri" target="_blank" rel="noreferrer">
              Galmuri
            </a>{' '}
            (SIL Open Font License 1.1, 이민서). 앱에서 쓰는 글자만 남겨 넣었어요.
          </p>
          <h3>상표</h3>
          <p className="dim">제품·회사 이름은 각 회사의 상표예요. 이 앱은 그 회사들과 관계없어요.</p>
        </div>
      </div>
    </div>
  )
}
