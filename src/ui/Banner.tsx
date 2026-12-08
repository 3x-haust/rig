import { call } from '../engine/bridge'
import { setEngine, useApp } from '../app/store'
import { Icon } from './Icon'

export function Banner() {
  const lost = useApp((s) => s.engine.deviceLost)
  const fallback = useApp((s) => s.engine.fallback)
  const openAudio = () => void call('open_window', { kind: 'settings', tab: 'audio' })
  if (lost)
    return (
      <div className="banner" role="alert">
        <Icon name="warn" />
        <span>{lost}가 빠졌어요. 다시 꽂으면 이어서 켜요. 소리는 멈췄어요.</span>
        <button className="btn small" onClick={openAudio}>
          다른 장치 고르기
        </button>
      </div>
    )
  return (
    <div className="banner" role="alert">
      <Icon name="warn" />
      <span>{fallback}</span>
      <button className="btn small" onClick={openAudio}>
        오디오 설정
      </button>
      <button className="btn small ghost icon" aria-label="닫기" onClick={() => setEngine({ fallback: null })}>
        <Icon name="close" />
      </button>
    </div>
  )
}
