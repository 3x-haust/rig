import { useEffect, useState } from 'react'
import { call } from '../engine/bridge'
import type { AppInfo } from '../engine/contract'

export function About() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [checked, setChecked] = useState(false)
  useEffect(() => {
    document.title = 'RIG에 관하여'
    void call('app_info').then(setInfo).catch(() => undefined)
  }, [])
  return (
    <div className="about">
      <img src="/app-icon.svg" alt="" width={96} height={96} />
      <h1>RIG</h1>
      <p className="dim num">
        버전 {info?.version ?? '—'} ({info?.build ?? '—'}){info?.fakeEngine ? ' · 시험용 엔진' : ''}
      </p>
      <div className="about-actions">
        <button className="btn" onClick={() => setChecked(true)}>
          업데이트 확인
        </button>
        <button className="btn" onClick={() => void call('open_window', { kind: 'credits', tab: null })}>
          만든 사람들·라이선스
        </button>
      </div>
      {checked && <p className="faint">지금 버전이 최신이에요</p>}
      <p className="faint small">제품 이름은 각 회사의 상표이고, 이 앱은 그 회사들과 관계없어요.</p>
    </div>
  )
}
