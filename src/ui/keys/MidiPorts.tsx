import { setPortOn } from '../../app/keyboard'
import { useApp } from '../../app/store'

export function MidiPorts() {
  const ports = useApp((s) => s.midi.ports)
  if (!ports.length) return <p className="faint">연결된 MIDI 건반 없음</p>
  return (
    <div className="midi-ports">
      {ports.map((p) => (
        <label key={p.id}>
          <span>{p.name}</span>
          <button className="toggle" role="switch" aria-checked={p.on} aria-label={p.name} onClick={() => setPortOn(p.name, !p.on)} />
        </label>
      ))}
    </div>
  )
}
