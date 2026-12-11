import { useEffect, useState } from 'react'
import { emitTo } from '@tauri-apps/api/event'
import { call } from '../engine/bridge'
import type { AppInfo } from '../engine/contract'

export function About() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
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
        <button className="btn" disabled={busy} onClick={async () => {
          setBusy(true)
          setStatus('업데이트를 확인하고 있어요…')
          try {
            const version = await call('update_check')
            if (version) await emitTo('main', 'app://update-ready', version)
            setStatus(version ? `RIG ${version} 설치 준비가 됐어요. 메인 창에서 다시 시작해 주세요.` : '지금 버전이 최신이에요')
          } catch (e) { setStatus(String(e)) }
          finally { setBusy(false) }
        }}>
          업데이트 확인
        </button>
        <button className="btn" onClick={() => void call('open_window', { kind: 'credits', tab: null })}>
          만든 사람들·라이선스
        </button>
      </div>
      <p className="faint" role="status">{status}</p>
      <p className="faint small">제품 이름은 각 회사의 상표이고, 이 앱은 그 회사들과 관계없어요.</p>
    </div>
  )
}
