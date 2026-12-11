import { blockParams, gearTitle } from '../gear/model'
import { usePhoto } from '../gear/photo'
import { chainOf, type Block, type Preset, type ReferenceTone } from '../model/types'

export interface ToneProposal {
  name: string
  changes: string[]
  pedalIds: string[]
  rig: Preset
  source: Preset
  tone: ReferenceTone
  count: number
}

function PedalCard({ block, proposal }: { block: Block; proposal: ToneProposal }) {
  const photo = usePhoto(block.gear)
  const gear = gearTitle(block)
  const old = chainOf(proposal.source).find(b => b.id === block.id)
  const slot = proposal.rig.stomps.findIndex(s => s?.includes(block.id))
  const controls = blockParams(block).defs.filter(d => block.values[d.id] !== undefined)
  return <article className="match-pedal">
    <div className="match-photo" style={{ borderColor: gear.color }}>
      {photo.src && !photo.dead ? <img src={photo.src} onError={photo.onError} alt="" /> : <b>{gear.brand}</b>}
    </div>
    <div><span className="match-tag">{old ? old.on ? '기존 페달 사용' : '페달 켜기' : '페달 추가'}</span>
      <h3>{gear.name}</h3><small>{[gear.brand, proposal.rig.pre.includes(block) ? '앰프 앞' : '캐비닛 뒤', slot >= 0 ? '풋스위치 ' + (slot + 1) : ''].filter(Boolean).join(' · ')}</small>
      <dl>{controls.map(d => <div key={d.id}><dt>{d.label}</dt><dd>{block.values[d.id]}</dd></div>)}</dl>
    </div>
  </article>
}

export function ToneResult({ proposal: p }: { proposal: ToneProposal }) {
  const blocks = chainOf(p.rig)
  const changedPedals = blocks.filter(b => p.pedalIds.includes(b.id))
  const otherChanges = p.changes.filter(line => !changedPedals.some(b => line.startsWith(gearTitle(b).name + ' ')))
  return <section className="tone-result">
    <header><p>{p.count}개 후보 비교 결과</p><h2>{p.name}</h2></header>
    {changedPedals.map(b => <PedalCard key={b.id} block={b} proposal={p} />)}
    <section><h3>적용할 신호 순서</h3>
      <ol className="signal-order">{blocks.filter(b => b.on).map(b => <li key={b.id} data-matched={p.pedalIds.includes(b.id) || undefined}>{gearTitle(b).name}</li>)}</ol>
    </section>
    {otherChanges.length > 0 && <section><h3>장비 설정 변경</h3><ul>{otherChanges.map((text, i) => <li key={i}>{text}</li>)}</ul></section>}
    <details><summary>입력 게인과 EQ 보정</summary>
      <p>입력 {p.tone.inputDb.toFixed(1)} dB · 출력 {p.tone.outputDb.toFixed(1)} dB</p>
      <div className="match-bands">{p.tone.bandsDb.map((db,i) => <div key={i}>
        <span>{[100,200,400,800,1600,3200,6400][i]} Hz</span><i aria-hidden="true"><b style={{ left: db < 0 ? (50 - Math.min(50, -db * 5)) + '%' : '50%', width: Math.min(50, Math.abs(db) * 5) + '%' }}/></i>
        <strong>{db > 0 ? '+' : ''}{db.toFixed(1)} dB</strong>
      </div>)}</div>
    </details>
  </section>
}
