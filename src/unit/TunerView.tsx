import type { Rig } from '../audio/rig'
import { usePitch } from '../ui/Header'

const SEGS = 41

export function TunerView({ rig, muted, onClose }: { rig: Rig | null; muted: boolean; onClose: () => void }) {
  const read = usePitch(rig, true)
  const mid = (SEGS - 1) / 2
  const pos = read ? Math.max(0, Math.min(SEGS - 1, Math.round(mid + read.cents / 2.5))) : -1
  const good = Boolean(read && Math.abs(read.cents) < 3)
  return (
    <div className={`tv${good ? ' good' : ''}`} onClick={onClose}>
      <div className="tv-top">
        <span>TUNER</span>
        <span>A4 = 440 Hz</span>
        <span>{muted ? '소리 꺼짐' : '소리 켜짐'}</span>
      </div>
      <div className="tv-note">
        <span className="tv-flat">{read && read.cents < -3 ? '◀' : ''}</span>
        <b>{read ? read.name : '—'}</b>
        <sub>{read ? read.octave : ''}</sub>
        <span className="tv-sharp">{read && read.cents > 3 ? '▶' : ''}</span>
      </div>
      <div className="tv-scale">
        {Array.from({ length: SEGS }, (_, i) => (
          <span key={i} className={`tv-seg${i === mid ? ' mid' : ''}${i % 10 === 0 ? ' major' : ''}${i === pos ? ' at' : ''}`} />
        ))}
      </div>
      <div className="tv-ticks">
        <span>-50</span>
        <span>-25</span>
        <span>0</span>
        <span>+25</span>
        <span>+50</span>
      </div>
      <div className="tv-hz">{read ? `${read.hz.toFixed(1)} Hz   ${read.cents > 0 ? '+' : ''}${read.cents.toFixed(0)} cent` : '줄을 하나 튕겨 보세요'}</div>
      <div className="tv-exit">TAP 스위치를 길게 누르거나 T, 화면을 누르면 돌아가요</div>
    </div>
  )
}
