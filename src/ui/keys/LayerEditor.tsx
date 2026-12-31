import * as A from '../../app/actions'
import { useApp, currentPreset } from '../../app/store'
import { EFFECTS, INSTRUMENT, layerValue, LEVEL, PAN, TRANSPOSE, type KeyParam } from '../../keys/instruments'
import { MAX_LAYERS, type Layer } from '../../model/types'
import { isStepped } from '../../gear/format'
import type { Layout } from '../App'
import { SwitchControl } from '../Editor'
import { Icon } from '../Icon'
import { Knob } from '../Knob'
import { instrumentMenu } from './LayerStack'

const isChoice = (d: KeyParam) => Boolean(d.options) && isStepped(d) && d.kind === 'switch'

export function LayerEditor({ layer: l, layout }: { layer: Layer; layout: Layout }) {
  const count = useApp((s) => currentPreset(s).layers?.length ?? 1)
  const inst = INSTRUMENT[l.kind]
  const groups = [...new Set(inst.params.map((d) => d.group))].sort((a, b) => Number(a === EFFECTS) - Number(b === EFFECTS))
  // Many knobs sit closer together so the whole instrument stays in view.
  const dense = inst.params.length > 20
  const size = layout.short || layout.narrow || dense ? 38 : 46
  const set = (d: KeyParam) => (v: number, group: string) => A.setLayerParam(l.id, d.id, v, group)
  return (
    <section id="region-editor" className="editor" style={{ height: layout.editH }} aria-label="악기 조절">
      <div className="ed-head">
        <h2 className="ed-model">{inst.name}</h2>
        <div className="ed-sub">건반</div>
      </div>
      <div className="layer-body" key={l.id}>
        <div className="layer-groups" data-dense={dense || layout.short || undefined} style={{ '--cell': `${size + (dense ? 24 : 26)}px` } as React.CSSProperties}>
          {groups.map((g) => {
            const defs = inst.params.filter((d) => d.group === g)
            if (g === EFFECTS) defs.sort((a, b) => Number(a.id === 'chorus') - Number(b.id === 'chorus'))
            if (g === '드로바') return <Drawbars key={g} layer={l} defs={defs} />
            const knobs = defs.filter((d) => !isChoice(d))
            const choices = defs.filter(isChoice)
            return (
              <div className="layer-group" role="group" aria-label={g} key={g}>
                {groups.length > 1 && <h3>{g}</h3>}
                <div className="layer-knobs">
                  {knobs.map((d) => <Knob key={d.id} def={d} value={layerValue(l, d)} onChange={set(d)} name={inst.name} size={size} midi={`${l.kind}:${d.id}`} />)}
                </div>
                {choices.length > 0 && <div className="layer-choices">
                  {choices.map((d) => <SwitchControl key={d.id} d={d} value={layerValue(l, d)} onChange={(v) => A.setLayerParam(l.id, d.id, v, `sw:${Date.now()}`)} />)}
                </div>}
              </div>
            )
          })}
          <div className="layer-group" role="group" aria-label="레이어">
            {groups.length > 1 && <h3>레이어</h3>}
            <div className="layer-knobs">
              <Knob def={LEVEL} value={l.level} onChange={(v, g) => A.setLayer(l.id, { level: v }, '음량 바꾸기', g)} name={inst.name} size={size} />
              <Knob def={PAN} value={l.pan} onChange={(v, g) => A.setLayer(l.id, { pan: v }, '좌우 바꾸기', g)} name={inst.name} size={size} />
              <Knob def={TRANSPOSE} value={l.transpose} onChange={(v, g) => A.setLayer(l.id, { transpose: v }, '음정 바꾸기', g)} name={inst.name} size={size} />
            </div>
            {count > 1 && <div className="layer-choices">
              <label className="sw">
                <span className="sw-label">서스테인 페달</span>
                <button className="toggle" role="switch" aria-checked={l.sustain} aria-label="서스테인 페달" onClick={() => A.setLayer(l.id, { sustain: !l.sustain }, '서스테인 페달')} />
              </label>
            </div>}
          </div>
        </div>
      </div>
      <div className="ed-foot">
        <div className="ed-side" />
        <button className="bypass" role="switch" aria-checked={!l.on} aria-label={`${inst.name} 바이패스`} data-tip={l.on ? '끄기' : '켜기'} data-key="B" onClick={() => A.toggleBlocks([l.id])}>
          BYPASS
        </button>
        <div className="ed-side end">
          <button className="ed-act" aria-haspopup="menu" disabled={count >= MAX_LAYERS} data-tip="악기 겹치기" onClick={(e) => instrumentMenu(e, A.addLayer)}><Icon name="plus" />추가</button>
          <button className="ed-act" aria-haspopup="menu" data-tip="악기 바꾸기" onClick={(e) => instrumentMenu(e, (k) => A.changeLayer(l.id, k), l.kind)}><Icon name="swap" />바꾸기</button>
          <button className="ed-act" disabled={count < 2} data-tip="악기 빼기" onClick={() => A.removeSelected([l.id])}><Icon name="trash" />빼기</button>
        </div>
      </div>
    </section>
  )
}

const BAR_COLOR = ['brown', 'brown', 'white', 'white', 'black', 'white', 'black', 'black', 'white']

function Drawbars({ layer, defs }: { layer: Layer; defs: KeyParam[] }) {
  return (
    <div className="layer-group" role="group" aria-label="드로바">
      <h3>드로바</h3>
      <div className="drawbars">
        {defs.map((d, i) => {
          const v = layerValue(layer, d)
          const set = (n: number, group: string) => A.setLayerParam(layer.id, d.id, Math.max(0, Math.min(8, n)), group)
          const at = (e: React.PointerEvent<HTMLElement>) => {
            const r = e.currentTarget.getBoundingClientRect()
            set(Math.round(((e.clientY - r.top - 18) / (r.height - 36)) * 8), e.currentTarget.dataset.group ?? '')
          }
          return (
            <div key={d.id} className="drawbar" data-color={BAR_COLOR[i]} role="slider" tabIndex={0} aria-orientation="vertical" aria-label={`드로바 ${d.label}`} aria-valuemin={0} aria-valuemax={8} aria-valuenow={v}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                e.currentTarget.dataset.group = A.newGesture()
                at(e)
              }}
              onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e) }}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
                if (!step) return
                e.preventDefault()
                e.stopPropagation()
                set(v + step, `key:${layer.id}:${d.id}`)
              }}>
              <span className="drawbar-rod" style={{ height: `calc(${v / 8} * (100% - 36px))` }} />
              <span className="drawbar-cap" style={{ top: `calc(${v / 8} * (100% - 36px))` }}><b className="num">{v}</b></span>
              <span className="drawbar-label">{d.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
