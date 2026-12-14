import { Row } from './ToolPage'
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
  beforeDb: number
  afterDb: number
}

function PedalCard({ block, proposal }: { block: Block; proposal: ToneProposal }) {
  const photo = usePhoto(block.gear)
  const gear = gearTitle(block)
  const old = chainOf(proposal.source).find(b => b.id === block.id)
  const slot = proposal.rig.stomps.findIndex(s => s?.includes(block.id))
  const controls = blockParams(block).defs.filter(d => block.values[d.id] !== undefined)
  return <article className="match-pedal">
    <div className="match-photo">
      {photo.src && !photo.dead ? <img src={photo.src} onError={photo.onError} alt="" /> : <b>{gear.brand}</b>}
    </div>
    <div><span className="match-tag"><span className="led on small" style={{ '--led': gear.color } as React.CSSProperties} />{old ? old.on ? '그대로 씀' : '켬' : '새로 넣음'}</span>
      <h3>{gear.name}</h3><small>{[gear.brand, proposal.rig.pre.includes(block) ? '앰프 앞' : '앰프 뒤', slot >= 0 ? '풋스위치 ' + (slot + 1) : ''].filter(Boolean).join(' · ')}</small>
      <dl>{controls.map(d => <div key={d.id}><dt>{d.label}</dt><dd>{block.values[d.id]}</dd></div>)}</dl>
    </div>
  </article>
}

export function ToneResult({ proposal: p }: { proposal: ToneProposal }) {
  const blocks = chainOf(p.rig)
  const changedPedals = blocks.filter(b => p.pedalIds.includes(b.id))
  const otherChanges = p.changes.filter(line => !changedPedals.some(b => line.startsWith(gearTitle(b).name + ' ')))
  return <div className="tone-result">
    <div className="tone-head"><h2>{p.name}</h2><span>7대역 오차 · 보정 전 {p.beforeDb.toFixed(2)} → 보정 후 {p.afterDb.toFixed(2)} dB</span></div>
    {changedPedals.length > 0 && <div className="match-pedals">{changedPedals.map(b => <PedalCard key={b.id} block={b} proposal={p} />)}</div>}
    <section className="tool-sec" aria-label="적용 내용">
      <Row label="신호 순서">
        <ol className="signal-order">{blocks.filter(b => b.on).map(b => <li key={b.id} data-matched={p.pedalIds.includes(b.id) || undefined}>{gearTitle(b).name}</li>)}</ol>
      </Row>
      {otherChanges.length > 0 && <Row label="장비 설정"><ul className="tone-changes">{otherChanges.map((text, i) => <li key={i}>{text}</li>)}</ul></Row>}
      <Row label="레벨">
        <span className="tool-hint">입력 {p.tone.inputDb > 0 ? '+' : ''}{p.tone.inputDb.toFixed(1)} dB · 출력 {p.tone.outputDb > 0 ? '+' : ''}{p.tone.outputDb.toFixed(1)} dB</span>
      </Row>
      <Row label="EQ 보정">
        <div className="match-bands">{p.tone.bandsDb.map((db,i) => <div key={i}>
          <span>{(p.tone.bassEq ? ['50','100','200','400','800','1.6k','3.2k'] : ['100', '200', '400', '800', '1.6k', '3.2k', '6.4k'])[i]}</span><i aria-hidden="true"><b style={{ left: db < 0 ? (50 - Math.min(50, -db * 5)) + '%' : '50%', width: Math.min(50, Math.abs(db) * 5) + '%' }}/></i>
          <strong>{db > 0 ? '+' : ''}{db.toFixed(1)} dB</strong>
        </div>)}</div>
      </Row>
    </section>
  </div>
}
