import { memo, useRef, useState, type CSSProperties } from 'react'
import { practiceTrackNames, type PracticeResult, type PracticeStem } from '../engine/contract'
import { Icon } from './Icon'

const colors = ['#d59eb8','#e2a26e','#d1ba68','#94c995','#78cabb','#93b9e1','#aba5e9','#c5a1d4','#deafaa','#89bec9','#a7b2bd']
const time = (s: number) => Math.floor(s / 60) + ':' + Math.floor(s % 60).toString().padStart(2, '0')
const Wave = memo(function Wave({ peaks }: { peaks: number[] }) {
  if (!peaks?.length) return null
  const top = peaks.map((v,i) => i + ',' + (16 - Math.min(1, Math.sqrt(v)) * 15))
  const bottom = peaks.map((v,i) => i + ',' + (16 + Math.min(1, Math.sqrt(v)) * 15)).reverse()
  return <svg aria-hidden="true" viewBox={'0 0 ' + (peaks.length - 1 || 1) + ' 32'} preserveAspectRatio="none"><polygon points={top.concat(bottom).join(' ')} fill="currentColor" /></svg>
})

export function useMixerControls() {
  const [mix, setMix] = useState({ muted: [] as number[], solo: [] as number[], db: Array<number>(11).fill(0) })
  const read = (m: typeof mix) => m.db.map((v,i) => m.muted.includes(i) || (m.solo.length > 0 && !m.solo.includes(i)) ? 0 : Math.pow(10, v / 20))
  const ref = useRef(mix)
  const change = (kind: 'solo' | 'muted' | 'db', i: number, value = 0) => {
    const m = ref.current
    const next = kind === 'db' ? { ...m, db: m.db.map((d,j) => j === i ? value : d) } :
      { ...m, [kind]: m[kind].includes(i) ? m[kind].filter(j => j !== i) : [...m[kind], i] }
    ref.current = next
    setMix(next)
  }
  const reset = () => { ref.current = { muted: [], solo: [], db: Array<number>(11).fill(0) }; setMix(ref.current) }
  return { mix, change, reset, levels: () => read(ref.current) }
}

interface Props {
  ready: PracticeResult; controls: ReturnType<typeof useMixerControls>
  playing: boolean; canPlay: boolean; pos: number; start: number; end: number; loop: boolean
  toggle: () => void; stop: () => void; seek: (v: number) => void; update: () => void; toggleLoop: () => void
  save: (track?: PracticeStem) => void; matchGuitar: () => void
}

export function PracticeTracks({ ready, controls, playing, canPlay, pos, start, end, loop, toggle, stop, seek, update, toggleLoop, save, matchGuitar }: Props) {
  const { mix, change } = controls
  const adjust = (kind: 'solo' | 'muted' | 'db', i: number, v?: number) => { change(kind,i,v); update() }
  return <section className="daw" aria-label="트랙">
    <div className="daw-transport">
      <button className="btn icon" aria-label={playing ? '일시정지' : '재생'} data-tip={playing ? '일시정지' : '재생'} data-key="Space" disabled={!canPlay} onClick={toggle}><Icon name={playing ? 'stop' : 'play'} size={14}/></button>
      <button className="btn icon" aria-label="처음으로" data-tip="처음으로" onClick={stop}><Icon name="prev" size={14}/></button>
      <button className="btn icon" aria-label="반복" data-tip="반복" aria-pressed={loop} onClick={toggleLoop}><Icon name="loop" size={14}/></button>
      <output>{time(pos)} / {time(ready.duration)}</output>
      <span className="grow" />
      <button className="btn small" onClick={matchGuitar}>일렉기타 톤 맞추기…</button>
      <button className="btn small" onClick={() => save()}>전체 WAV 저장…</button>
    </div>
    <div className="daw-ruler"><div>{ready.stems.length}트랙</div><div className="daw-time">
      {[0,.25,.5,.75,1].map(f => <span key={f}>{time(f * ready.duration)}</span>)}
      <input type="range" aria-label="재생 위치" min={0} max={ready.duration} value={pos} step={0.01} onChange={e => seek(Number(e.target.value))} />
    </div></div>
    {ready.stems.map((t,i) => {
      const name = practiceTrackNames[t]
      const muted = mix.muted.includes(i), solo = mix.solo.includes(i)
      return <div className="daw-track" key={t} style={{'--track': colors[i]} as CSSProperties}>
        <div className="daw-strip"><span className="dot" aria-hidden="true" /><strong>{name}</strong>
          <button className="mute" aria-label={name+' 음소거'} data-tip="음소거" aria-pressed={muted} onClick={() => adjust('muted',i)}>M</button>
          <button className="solo" aria-label={name+' 솔로'} data-tip="솔로" aria-pressed={solo} onClick={() => adjust('solo',i)}>S</button>
          <button aria-label={name+' WAV 저장'} data-tip="WAV 저장" onClick={() => save(t)}>WAV</button>
          <label><input type="range" min={-60} max={6} step={1} value={mix.db[i]} aria-label={name+' 음량'} aria-valuetext={mix.db[i]+' dB'} onChange={e => adjust('db',i,Number(e.target.value))}/><output>{mix.db[i] > 0 ? '+' : ''}{mix.db[i]} dB</output></label>
        </div>
        <button className="wave-lane" aria-label={name+' 파형에서 재생 위치 이동'} data-dim={muted || (mix.solo.length > 0 && !solo) || undefined}
          onClick={e => { const box = e.currentTarget.getBoundingClientRect(); seek(e.detail ? (e.clientX-box.left)/box.width*ready.duration : start) }}>
          <Wave peaks={ready.peaks?.[i]} />
          <i className="wave-selection" style={{left: 100*start/ready.duration+'%',width: 100*(end-start)/ready.duration+'%'}}/>
          <i className="wave-playhead" style={{left: Math.min(99.9,100*pos/ready.duration)+'%'}}/>
        </button>
      </div>
    })}
  </section>
}
