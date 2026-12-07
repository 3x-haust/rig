import { useEffect, useRef, useState } from 'react'
import type { LatencyReport, Rig } from '../audio/rig'
import { isBluetooth, isBuiltIn, outputLabel } from '../audio/devices'

const ms = (v: number) => (v < 0.05 ? '0' : v < 10 ? v.toFixed(1) : String(Math.round(v)))
const chrome = /Chrome\//.test(navigator.userAgent)

export function useLatency(rig: Rig | null, outputId?: string) {
  const [rep, setRep] = useState<LatencyReport | null>(null)
  const [out, setOut] = useState<string | undefined>()
  const hist = useRef<number[]>([])
  useEffect(() => {
    if (!rig) {
      setRep(null)
      return
    }
    hist.current = []
    const tick = () => {
      const r = rig.latency()
      const h = hist.current
      h.push(r.underruns ?? 0)
      if (h.length > 10) h.shift()
      setRep({ ...r, underruns: h.length >= 10 && !rig.loading() ? h[h.length - 1] - h[0] : 0 })
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [rig])
  useEffect(() => {
    const load = () => void outputLabel(outputId).then(setOut)
    load()
    navigator.mediaDevices?.addEventListener('devicechange', load)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', load)
  }, [outputId, rig])
  return { rep, out }
}

export function warningsOf(rep: LatencyReport, out?: string) {
  const w: string[] = []
  if (isBluetooth(out) || rep.output > 60) w.push(`블루투스 출력이에요${out ? ` (${out})` : ''}. 150ms 넘게 늦어서 연주가 안 돼요. 유선 헤드폰이나 인터페이스 출력으로 바꿔 주세요.`)
  if (rep.live && isBuiltIn(rep.inputLabel)) w.push('내장 마이크로 듣고 있어요. 기타는 오디오 인터페이스로 연결해 주세요.')
  if (rep.live && rep.inputRate && Math.abs(rep.inputRate - rep.rate) > 1)
    w.push(`입력 ${rep.inputRate / 1000}kHz, 출력 ${rep.rate / 1000}kHz로 달라서 변환이 생겨요. 오디오 MIDI 설정에서 둘 다 같게(48kHz) 맞추세요.`)
  if (rep.mode === 'safe') w.push("'안정 우선'이라 몇 ms 더 늦어요. 끊김이 없으면 입출력에서 '최저 지연'으로 바꾸세요.")
  if (rep.mode === 'low' && (rep.underruns ?? 0) > 3) w.push("소리가 끊기고 있어요. 계속 끊기면 입출력에서 '안정 우선'으로 바꾸세요.")
  if (!chrome) w.push('크롬에서 지연이 가장 낮아요. 이 브라우저는 지연 설정을 무시해요.')
  return w
}

export function LatencyChip({ rig, outputId, onOpen, open }: { rig: Rig | null; outputId?: string; onOpen: () => void; open: boolean }) {
  const { rep, out } = useLatency(rig, outputId)
  if (!rep) return null
  const total = rep.dsp + rep.input + rep.base + rep.output
  const warn = warningsOf(rep, out).length > 0
  return (
    <button className={`lat-chip${warn ? ' warn' : ''}${open ? ' on' : ''}`} onClick={onOpen} title="지연 자세히">
      <span>{ms(total)}ms</span>
      <i>RIG {ms(rep.dsp)}</i>
    </button>
  )
}

export function LatencyPanel({ rig, outputId, onClose }: { rig: Rig | null; outputId?: string; onClose: () => void }) {
  const { rep, out } = useLatency(rig, outputId)
  const [measured, setMeasured] = useState<number | null | 'busy' | 'fail'>(null)
  if (!rep) return null
  const total = rep.dsp + rep.input + rep.base + rep.output
  const rows: [string, number, string][] = [
    ['RIG 처리', rep.dsp, '앰프·페달·캐비닛 계산. 미리 읽기·버퍼 없이 바로 처리해요'],
    ['입력', rep.input, rep.live ? '인터페이스 → 브라우저' : '샘플 연주라 입력 지연 없음'],
    ['브라우저', rep.base, `한 번에 ${rep.quantum}샘플씩 처리 (${rep.rate / 1000}kHz)`],
    ['출력', rep.output, `브라우저 → ${out ?? '출력 장치'}`],
  ]
  const warns = warningsOf(rep, out)
  const measure = async () => {
    if (!rig) return
    setMeasured('busy')
    const r = await rig.roundTrip().catch(() => null)
    setMeasured(r === null ? 'fail' : r)
  }
  return (
    <div className="lat-panel" role="dialog" aria-label="지연">
      <div className="lat-head">
        <b>지연 {ms(total)}ms</b>
        <span>줄 치고 소리가 나기까지</span>
        <button className="lcd-btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <table className="lat-rows">
        <tbody>
          {rows.map(([k, v, d]) => (
            <tr key={k} className={k === 'RIG 처리' ? 'ours' : ''}>
              <th>{k}</th>
              <td className="num">{ms(v)}ms</td>
              <td className="dim">{d}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lat-note">RIG가 더하는 지연은 리샘플이 필요한 캡처 하나당 0.2ms 정도예요. 나머지는 브라우저·OS의 소리 길이에요. 브라우저 안쪽 버퍼 몇 ms는 브라우저가 알려 주지 않아 빠져 있어요.</p>
      {warns.map((w) => (
        <div key={w} className="lat-warn">
          {w}
        </div>
      ))}
      <div className="lat-tips">
        <b>더 줄이려면</b>
        <span>오디오 인터페이스 + 유선 헤드폰</span>
        <span>인터페이스 설정에서 버퍼 64~128샘플</span>
        <span>입력·출력 샘플레이트 같게</span>
        <span>크롬 사용 (크롬 맥 + 인터페이스 왕복 보통 15~30ms)</span>
      </div>
      {rep.live && (
        <div className="lat-measure">
          <button className="lcd-btn" disabled={measured === 'busy'} onClick={() => void measure()}>
            {measured === 'busy' ? '재는 중…' : '실제로 재기'}
          </button>
          <span>
            {typeof measured === 'number'
              ? `실측 왕복 ${measured.toFixed(1)}ms`
              : measured === 'fail'
                ? '못 쟀어요. 케이블과 입력 단자를 확인해 주세요.'
                : '인터페이스 출력을 케이블로 지금 입력에 잇고 누르세요. 딸깍 소리가 나요.'}
          </span>
        </div>
      )}
    </div>
  )
}
