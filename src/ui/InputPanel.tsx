import { useEffect, useState } from 'react'
import { DI_CLIPS } from '../audio/library'
import { Knob } from './Knob'
import { isBluetooth, isBuiltIn } from '../audio/devices'

export interface InputPrefs {
  type: 'live' | 'clip'
  deviceId?: string
  channel: number
  clip: string
  trim: number
  latency: 'low' | 'safe'
  outputId?: string
  tunerMute: boolean
}

export const defaultInput: InputPrefs = {
  type: 'clip',
  channel: 0,
  clip: DI_CLIPS[0].url,
  trim: 0,
  latency: 'low',
  tunerMute: true,
}

export function InputPanel({
  prefs,
  onChange,
  onClose,
  error,
  channels,
}: {
  prefs: InputPrefs
  onChange: (p: InputPrefs) => void
  onClose: () => void
  error: string | null
  channels: number
}) {
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([])
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    const load = () =>
      navigator.mediaDevices.enumerateDevices().then((d) => {
        setInputs(d.filter((x) => x.kind === 'audioinput'))
        setOutputs(d.filter((x) => x.kind === 'audiooutput'))
      })
    void load()
    navigator.mediaDevices.addEventListener('devicechange', load)
    return () => navigator.mediaDevices.removeEventListener('devicechange', load)
  }, [prefs.type])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const current = inputs.find((d) => d.deviceId === prefs.deviceId) ?? inputs[0]
  const builtInMic = prefs.type === 'live' && current && isBuiltIn(current.label)
  const outDev = outputs.find((d) => d.deviceId === (prefs.outputId || 'default')) ?? outputs[0]
  const btOut = outDev && isBluetooth(outDev.label)
  const supportsSink = 'setSinkId' in AudioContext.prototype

  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>입력 · 출력</h2>
          <button className="btn ghost" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="sheet-body io">
          <div className="seg-ctl">
            <button className={prefs.type === 'live' ? 'on' : ''} onClick={() => onChange({ ...prefs, type: 'live' })}>
              기타 연결 (인터페이스)
            </button>
            <button className={prefs.type === 'clip' ? 'on' : ''} onClick={() => onChange({ ...prefs, type: 'clip' })}>
              샘플 연주로 듣기
            </button>
          </div>
          {prefs.type === 'live' ? (
            <>
              <label className="field">
                <span>입력 장치</span>
                <select value={prefs.deviceId ?? ''} onChange={(e) => onChange({ ...prefs, deviceId: e.target.value || undefined })}>
                  <option value="">기본 장치</option>
                  {inputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || '이름 없는 장치'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>기타 꽂은 단자</span>
                <select value={prefs.channel} onChange={(e) => onChange({ ...prefs, channel: Number(e.target.value) })}>
                  <option value={0}>1번 입력</option>
                  <option value={1} disabled={channels < 2}>
                    2번 입력
                  </option>
                  <option value={2} disabled={channels < 2}>
                    1+2 같이
                  </option>
                </select>
              </label>
              {builtInMic && <div className="warn">내장 마이크예요. 기타는 오디오 인터페이스로 연결해야 지연·잡음이 적어요. 스피커로 들으면 하울링이 날 수 있어요.</div>}
            </>
          ) : (
            <label className="field">
              <span>샘플 연주 (DI 녹음)</span>
              <select value={prefs.clip} onChange={(e) => onChange({ ...prefs, clip: e.target.value })}>
                {DI_CLIPS.map((c) => (
                  <option key={c.url} value={c.url}>
                    {c.name.replace(' - Guitar', ' · 기타').replace(' - Bass', ' · 베이스')}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="io-row">
            <Knob
              p={{ id: 'trim', label: 'INPUT TRIM', min: -18, max: 18, default: 0, step: 0.5, unit: 'dB' }}
              value={prefs.trim}
              onChange={(v) => onChange({ ...prefs, trim: v })}
              look="chrome"
              size={44}
              ink="#ddd"
            />
            <div className="dim small-text">기타를 세게 쳤을 때 위쪽 IN 미터가 노란 칸까지 오게 맞추면 좋아요. 빨간 칸이면 줄여 주세요.</div>
          </div>
          <label className="field">
            <span>지연 설정</span>
            <select value={prefs.latency} onChange={(e) => onChange({ ...prefs, latency: e.target.value as InputPrefs['latency'] })}>
              <option value="low">최저 지연 (권장 · 64샘플 단위)</option>
              <option value="safe">안정 우선 (소리가 끊기면 · 약 10ms 더)</option>
            </select>
          </label>
          {supportsSink && (
            <label className="field">
              <span>출력 장치</span>
              <select value={prefs.outputId ?? ''} onChange={(e) => onChange({ ...prefs, outputId: e.target.value || undefined })}>
                <option value="">기본 출력</option>
                {outputs
                  .filter((d) => d.deviceId !== 'default')
                  .map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || '이름 없는 장치'}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {btOut && <div className="warn">블루투스 출력이에요. 150ms 넘게 늦어서 연주가 안 돼요. 유선 헤드폰이나 인터페이스 출력을 고르세요.</div>}
          <label className="check">
            <input type="checkbox" checked={prefs.tunerMute} onChange={(e) => onChange({ ...prefs, tunerMute: e.target.checked })} />
            튜너 켜면 소리 끄기
          </label>
          {error && <div className="err">{error}</div>}
        </div>
      </div>
    </div>
  )
}
