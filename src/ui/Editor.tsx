import { useEffect, useRef, useState } from 'react'
import * as A from '../app/actions'
import { playingPreset, selection, setUi, useApp } from '../app/store'
import { blockParams, gearInfo, gearTitle, irName, soundLabel, valueOf } from '../gear/model'
import { inertReason } from '../gear/params'
import { SOUNDS, capturesOf, type CatalogSound } from '../gear/catalog'
import { fmt } from '../gear/format'
import type { ParamDef } from '../gear/types'
import { modelInfo } from '../engine/sync'
import { findBlock, findLayer, slotOf, type Block } from '../model/types'
import { controlIds } from '../engine/roles'
import { isTauri } from '../platform'
import { Knob } from './Knob'
import { PhotoGear } from './PhotoGear'
import { CabStage, micWhere } from './CabMic'
import { MIC_PARAMS, MIC2_LEVEL, micKey, micState, micValue } from '../gear/cabSpeakers'
import { MICS, micModel } from '../gear/mics'
import { Icon } from './Icon'
import { menuFromEvent } from './ContextMenu'
import { SoundPopover } from './SoundPopover'
import { LayerEditor } from './keys/LayerEditor'
import type { Layout } from './App'

const isSwitch = (d: ParamDef) => d.kind === 'switch' || d.kind === 'button' || d.kind === 'mini'

export function Editor({ layout }: { layout: Layout }) {
  const [precision, setPrecision] = useState(false)
  const p = useApp(playingPreset)
  const sel = useApp((s) => selection(s))
  const popover = useApp((s) => s.ui.popover)
  useApp((s) => s.engine.report)
  const block = findBlock(p, sel[0]) ?? p.amp
  const zone = slotOf(p, block.id) ?? 'amp'

  const layer = findLayer(p, sel[0])
  if (layer) return <LayerEditor layer={layer} layout={layout} />
  if (sel.length > 1) return <MultiEditor ids={sel} layout={layout} />

  const t = gearTitle(block)
  const kind = gearInfo(block.gear)?.kind ?? 'pedal'
  const stomp = zone === 'pre' || zone === 'post'
  const add = () => {
    if (!stomp) return A.openSlot({ kind: 'insert', zone: zone === 'amp' ? 'pre' : 'post', at: zone === 'amp' ? p.pre.length : 0 })
    A.openSlot({ kind: 'insert', zone, at: p[zone].findIndex((b) => b.id === block.id) + 1 })
  }

  return (
    <section id="region-editor" className="editor" style={{ height: layout.editH }} aria-label="장비 조절"
      data-block={block.id} data-slot={zone} data-drop={'block:' + block.id}>
      <div className="ed-head">
        <h2 className="ed-model">{t.brand && <span>{t.brand} </span>}{t.name}</h2>
        <div className="ed-sub">{zone === 'amp' ? '앰프' : zone === 'cab' ? '캐비닛' : t.subKo}</div>
      </div>
      {kind === 'cab' ? (
        <CabView block={block} layout={layout} />
      ) : precision ? (
        <div className="precision" key={block.id}>
          <KnobArea block={block} layout={layout} only={stripParams(block, true)} expanded />
        </div>
      ) : (
        <DeviceView block={block} zone={zone} layout={layout} />
      )}
      <div className="ed-foot">
        <div className="ed-side">
          {kind !== 'cab' && (
            <>
              <button className="ed-text" aria-pressed={precision} data-tip={precision ? '사진 위에서 조절하기' : '모든 값을 노브로 보기'} onClick={() => setPrecision(!precision)}>
                {precision ? '사진으로' : '모든 노브'}
              </button>
              <div className="chip-wrap">
                <button className="ed-text" aria-label={`소리 고르기 · ${soundLabel(block)}`} data-tip={soundLabel(block)} aria-haspopup="dialog" aria-expanded={popover === 'sound'} onClick={() => setUi({ popover: popover === 'sound' ? null : 'sound' })}>
                  소리
                </button>
                {popover === 'sound' && <SoundPopover block={block} />}
              </div>
              <DelaySync block={block} tempo={p.tempo} />
            </>
          )}
        </div>
        <button className="bypass" role="switch" aria-checked={!block.on} aria-label={`${t.name} 바이패스`} data-tip={block.on ? '끄기' : '켜기'} data-key="B" onClick={() => A.toggleBlocks([block.id])}>
          BYPASS
        </button>
        <div className="ed-side end">
          <button className="ed-act" data-tip="다음 자리에 페달 넣기" onClick={add}><Icon name="plus" />추가</button>
          <button className="ed-act" data-key="R" data-tip="장비 바꾸기" onClick={() => A.openSlot({ kind: 'replace', id: block.id })}><Icon name="swap" />바꾸기</button>
          <button className="ed-act" disabled={!stomp} data-tip={stomp ? '체인에서 빼기' : '앰프와 캐비닛은 바꾸기만 돼요'} onClick={() => A.removeSelected([block.id])}><Icon name="trash" />빼기</button>
        </div>
      </div>
    </section>
  )
}

function DelaySync({ block, tempo }: { block: Block; tempo: number }) {
  if (block.gear !== 'boss-dd8' || block.sound?.type !== 'circuit' || !block.on) return null
  const synced = block.beat && block.values.mode === 2
  return (
    <button className="ed-text num" data-tip="박자 전환 · 4분 → 점8분 → 8분" onClick={() => A.cycleDelay(block.id)}>
      {synced ? `${block.beat === 1 ? '4분' : block.beat === 0.75 ? '점8분' : '8분'} · ${Math.round((60000 * block.beat!) / tempo)} ms` : '템포 맞추기'}
    </button>
  )
}

/** Title row and bottom bar around the gear. */
const FRAME = 60 + 58

function stripHeight(defs: ParamDef[]) {
  if (!defs.length) return 0
  return defs.length <= 3 && !defs.some(isSwitch) ? 74 : 118
}

function photoIds(block: Block): Set<string> {
  const g = gearInfo(block.gear)
  if (!g?.pedal || g.kind === 'box') return new Set()
  return new Set(controlIds(g.pedal).filter((x): x is string => Boolean(x)))
}

function stripParams(block: Block, all = false): ParamDef[] {
  const bp = blockParams(block, modelInfo(block.id))
  const on = photoIds(block)
  return bp.defs.filter((d) => !inertReason(d.id, bp.roles[d.id] ?? d.id, d.options) && (all || !on.has(d.id)))
}

function DeviceView({ block, zone, layout }: { block: Block; zone: string; layout: Layout }) {
  const bodyH = layout.editH - FRAME
  const W = layout.mainW - 48
  const rest = stripParams(block)
  const stripH = stripHeight(rest)
  const roomH = Math.max(80, bodyH - stripH - 24)
  const g = gearInfo(block.gear)
  if (zone === 'amp' && g) return <AmpView block={block} layout={layout} roomH={roomH + 24} W={W} rest={rest} />
  const ppi = Math.min(roomH / (g?.heightIn || 5), W / (g?.widthIn || 3), 150)
  return (
    <div className="device" style={{ height: bodyH }}>
      <div className="device-room" style={{ height: roomH + 24 }}>
        <div className={`dev${block.on ? '' : ' off'}`}>
          <PhotoGear key={block.id} block={block} ppi={ppi} onParam={(id, v, grp) => A.setParam(block.id, id, v, grp)} onToggle={() => A.toggleBlocks([block.id])} />
        </div>
      </div>
      {rest.length > 0 && <KnobArea block={block} layout={layout} only={rest} />}
    </div>
  )
}

function AmpView({ block, layout, roomH, W, rest }: { block: Block; layout: Layout; roomH: number; W: number; rest: ParamDef[] }) {
  const g = gearInfo(block.gear)!
  const ctl = (g.pedal?.controls ?? []).filter((c) => c.type !== 'led')
  const ppi = Math.min((W * 0.92) / g.widthIn, (roomH * 1.65) / g.heightIn, 110)
  const H = g.heightIn * ppi
  const ys = ctl.map((c) => c.y)
  const mid = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0.5
  const shift = H > roomH ? Math.max(0, Math.min(H - roomH, mid * H - roomH * 0.42)) : 0
  return (
    <div className="device" style={{ height: layout.editH - FRAME }}>
      <div className="device-room amp" style={{ height: roomH }}>
        <div className={`amp-shot${block.on ? '' : ' off'}`} style={{ transform: `translateY(${H > roomH ? (shift === 0 ? 18 : -shift) : (roomH - H) / 2}px)` }}>
          <PhotoGear block={block} ppi={ppi} onParam={(id, v, grp) => A.setParam(block.id, id, v, grp)} onToggle={() => A.toggleBlocks([block.id])} />
        </div>
        {H > roomH && <div className="amp-fade" />}
      </div>
      {rest.length > 0 && <KnobArea block={block} layout={layout} only={rest} />}
    </div>
  )
}

function KnobArea({ block, layout, only, expanded = false }: { block: Block; layout: Layout; only: ParamDef[]; expanded?: boolean }) {
  const bp = blockParams(block, modelInfo(block.id))
  const sound = only.map((def) => {
    const matches = only.filter((d) => d.label === def.label)
    if (matches.length < 2) return def
    const number = matches.indexOf(def) + 1
    return { ...def, label: `${def.label} ${number}` }
  })
  const knobs = sound.filter((d) => !isSwitch(d))
  const switches = sound.filter(isSwitch)
  const cell = expanded ? (layout.narrow ? 108 : 126) : layout.wide ? 112 : 88
  const per = expanded ? Math.max(1, knobs.length) : Math.max(3, Math.min(layout.wide ? 14 : 10, Math.floor((layout.mainW - 80) / cell)))
  const dia = expanded ? (layout.short ? 62 : 80) : 52
  const extras = knobs.filter((d) => bp.extras.has(d.id))
  const main = knobs.filter((d) => !bp.extras.has(d.id))
  const pages: ParamDef[][] = []
  for (let i = 0; i < main.length; i += per) pages.push(main.slice(i, i + per))
  if (extras.length) {
    const lastPage = pages[pages.length - 1]
    if (lastPage && lastPage.length + extras.length <= per) lastPage.push(...extras)
    else pages.push(extras)
  }
  if (!pages.length) pages.push([])
  const pageKey = block.id
  const page = Math.min(useApp((s) => s.ui.page[pageKey] ?? 0), pages.length - 1)
  const setPage = (n: number) => setUi((u) => ({ page: { ...u.page, [pageKey]: Math.max(0, Math.min(pages.length - 1, n)) } }))
  const t = gearTitle(block)
  const name = `${t.brand} ${t.name}`.trim()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const f = (e: Event) => setPage(page + (e as CustomEvent<number>).detail)
    window.addEventListener('rig:page', f)
    return () => window.removeEventListener('rig:page', f)
  })

  return (
    <div
      ref={ref}
      className={`knob-area${!expanded && stripHeight(only) === 74 ? ' compact' : ''}`}
      onWheel={(e) => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 30 && !(e.target as Element).closest('[role="slider"]')) setPage(page + Math.sign(e.deltaX))
      }}
    >
      <div className="knob-row" role="group" aria-label={`${name} 노브`} style={{ '--cell': `${cell}px` } as React.CSSProperties}>
        {pages[page].map((d) => (
          <Knob key={d.id} def={d} value={valueOf(block, d)} onChange={(v, grp) => A.setParam(block.id, d.id, v, grp)} name={name} size={dia} midi={`${block.gear}:${d.id}`} />
        ))}
        {!pages[page].length && <p className="faint">조절할 노브가 없어요.</p>}
      </div>
      {pages.length > 1 && (
        <div className="page-dots" role="tablist" aria-label="노브 페이지">
          {pages.map((_, i) => (
            <button key={i} role="tab" aria-selected={i === page} aria-label={`${i + 1}쪽`} data-tip="노브 페이지" data-key="[ ]" onClick={() => setPage(i)} />
          ))}
        </div>
      )}
      {switches.length > 0 && (
        <div className="switch-row">
          {switches.map((d) => (
            <SwitchControl key={d.id} d={d} value={valueOf(block, d)} onChange={(v) => A.setParam(block.id, d.id, v, `sw:${Date.now()}`)} />
          ))}
        </div>
      )}
    </div>
  )
}

export function SwitchControl({ d, value, onChange }: { d: ParamDef; value: number; onChange: (v: number) => void }) {
  const n = d.max - d.min + 1
  if (n === 2 && !d.options?.length)
    return (
      <label className="sw">
        <span className="sw-label">{d.label}</span>
        <button className="toggle" role="switch" aria-checked={value >= d.max} aria-label={d.label} onClick={() => onChange(value >= d.max ? d.min : d.max)} />
      </label>
    )
  return (
    <div className="sw">
      <span className="sw-label">{d.label}</span>
      <div className="seg" role="radiogroup" aria-label={d.label}>
        {Array.from({ length: n }, (_, i) => (
          <button key={i} role="radio" aria-checked={Math.round(value) === d.min + i} onClick={() => onChange(d.min + i)}>
            {fmt(d, d.min + i)}
          </button>
        ))}
      </div>
    </div>
  )
}

function cabIrs(block: Block): CatalogSound[] {
  const g = gearInfo(block.gear)
  const own = g?.pedal ? capturesOf(g.pedal).filter((s) => s.kind === 'ir') : []
  if (own.length) return own
  const size = g?.pedal?.subcategory?.toLowerCase() ?? ''
  const brand = g?.pedal?.brand?.toLowerCase() ?? ''
  const score = (s: CatalogSound) => {
    const text = `${s.model ?? ''} ${s.settings ?? ''}`.toLowerCase()
    return (size && text.includes(size) ? 2 : 0) + (brand && s.brand?.toLowerCase() === brand ? 1 : 0)
  }
  const all = SOUNDS.filter((s) => s.kind === 'ir' && s.gear === 'cab-ir' && !s.manual && (s.path || s.url))
  return all
    .map((s, i) => ({ s, i, k: score(s) }))
    .sort((a, b) => b.k - a.k || a.i - b.i)
    .slice(0, 60)
    .map((x) => x.s)
}

function CabView({ block, layout }: { block: Block; layout: Layout }) {
  const [active, setActive] = useState<1 | 2>(1)
  const [irOpen, setIrOpen] = useState(false)
  const bodyH = layout.editH - FRAME
  const panelW = layout.wide ? 380 : 320
  const two = micState(block, 1, 2).on
  const n: 1 | 2 = two ? active : 1
  const t = gearTitle(block)
  const bp = blockParams(block)
  const size = layout.wide ? 60 : 46
  const pickMic = (which: 1 | 2) => (e: React.MouseEvent) => {
    const cur = micState(block, 1, which).model
    const groups = ['다이내믹', '리본', '콘덴서'] as const
    menuFromEvent(
      e,
      groups.flatMap((g, i) => [
        ...(i ? ['-' as const] : []),
        ...MICS.filter((m) => m.type === g).map((m) => ({ label: m.name, hint: g, checked: m.id === cur, run: () => A.setCabMic({ [micKey(which, 'Model')]: m.id }, `mic-model:${Date.now()}`) })),
      ]),
    )
  }
  const MicRow = ({ which }: { which: 1 | 2 }) => {
    const m = micState(block, 1, which)
    const model = micModel(m.model)
    const sel = which === n
    return (
      <div className={`mic-row${sel ? ' sel' : ''}${m.on ? '' : ' off'}`} onPointerDown={() => m.on && setActive(which)}>
        <span className="mic-no num">{which}</span>
        <div className="mic-main">
          <button className="mic-pick" aria-haspopup="menu" aria-label={`마이크 ${which} 종류`} onClick={(e) => { if (m.on) { setActive(which); pickMic(which)(e) } }} disabled={!m.on}>
            <span>{model.name}</span>
            <Icon name="down" size={12} />
          </button>
          <span className="mic-sub">{m.on ? `${model.type} · ${micWhere(block, which)} · ${m.cm} cm` : model.type}</span>
        </div>
        {which === 2 && (
          <button
            className="toggle"
            role="switch"
            aria-checked={m.on}
            aria-label="마이크 2"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              A.setCabMic({ mic2On: m.on ? 0 : 1 }, `mic2:${Date.now()}`)
              setActive(m.on ? 1 : 2)
            }}
          />
        )}
      </div>
    )
  }
  return (
    <div className="device cab-view" style={{ height: bodyH }}>
      <div className="cab-panel" style={{ width: panelW }}>
        <div className="cab-sec">
          <div className="cab-title">마이크</div>
          <MicRow which={1} />
          <MicRow which={2} />
          <div className="cab-knobs" style={{ '--cell': `${size + 26}px` } as React.CSSProperties}>
            {MIC_PARAMS.map((d) => (
              <Knob key={d.id} def={d} value={micValue(block, d.id, n)} onChange={(v, grp) => A.setCabMic({ [n === 1 ? d.id : d.id.replace('mic', 'mic2')]: v }, grp)} name={`마이크 ${n}`} size={size} />
            ))}
            {n === 2 && <Knob def={MIC2_LEVEL} value={micValue(block, 'mic2Level', 2)} onChange={(v, grp) => A.setCabMic({ mic2Level: v }, grp)} name="마이크 2" size={size} />}
          </div>
        </div>
        <div className="cab-sec">
          <div className="cab-title">캐비닛</div>
          <div className="cab-knobs" style={{ '--cell': `${size + 26}px` } as React.CSSProperties}>
            {bp.defs.map((d) => (
              <Knob key={d.id} def={d} value={valueOf(block, d)} onChange={(v, grp) => A.setParam(block.id, d.id, v, grp)} name={t.name} size={size} />
            ))}
          </div>
          <div className="ir-line">
            <span className="faint">IR</span>
            <span className="ir-name">{irLabel(block)}</span>
            <button className="btn small" aria-expanded={irOpen} onClick={() => setIrOpen(!irOpen)}>
              바꾸기
            </button>
            {irOpen && <IrPopover block={block} onClose={() => setIrOpen(false)} />}
          </div>
        </div>
      </div>
      <CabStage block={block} width={layout.mainW - panelW} height={bodyH} active={n} onActive={setActive} />
    </div>
  )
}

function irLabel(block: Block) {
  if (block.ir?.startsWith('file:')) return irName(block.ir)
  const s = SOUNDS.find((x) => x.id === block.ir)
  return s ? [s.model, s.author].filter(Boolean).join(' · ') : '기본'
}

function IrPopover({ block, onClose }: { block: Block; onClose: () => void }) {
  const irs = cabIrs(block)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element
      if (!ref.current?.contains(t) && !t.closest('.ir-line')) onClose()
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [onClose])
  const user = block.ir?.startsWith('file:') ? block.ir : null
  const pickFile = async () => {
    if (!isTauri) return
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ multiple: false, filters: [{ name: 'IR', extensions: ['wav'] }] })
    if (!path) return
    const { dropFiles } = await import('../app/files')
    await dropFiles([String(path)], { kind: 'block', id: block.id })
    onClose()
  }
  return (
    <div ref={ref} className="popover ir-pop" role="dialog" aria-label="IR">
      <div className="ir-list disp" role="listbox" aria-label="IR">
        {user && (
          <button role="option" aria-selected className="ir-row">
            <span>{irName(user)}</span>
            <span className="faint">내 IR</span>
          </button>
        )}
        {irs.map((s) => (
          <button key={s.id} role="option" aria-selected={block.ir === s.id} className="ir-row" onClick={() => { A.setSound(block.id, undefined, s.id); onClose() }}>
            <span>{[s.model, s.settings].filter(Boolean).join(' · ') || s.id}</span>
            <span className="faint">{s.author}</span>
          </button>
        ))}
        {!irs.length && !user && <p className="faint pad">이 캐비닛에 맞는 IR이 없어요.</p>}
      </div>
      <div className="pp-foot">
        <button className="btn small ghost" onClick={() => void pickFile()}>
          내 IR 파일…
        </button>
      </div>
    </div>
  )
}

function MultiEditor({ ids, layout }: { ids: string[]; layout: Layout }) {
  const p = useApp(playingPreset)
  const blocks = ids.map((id) => findBlock(p, id)).filter((b): b is Block => Boolean(b))
  return (
    <section id="region-editor" className="editor" style={{ height: layout.editH }} aria-label="편집 패널">
      <div className="ed-head">
        <span className="ed-model">장비 {blocks.length}개 선택</span>
        <button className="btn icon ghost" aria-label="여러 장비 선택 해제" onClick={() => A.select(ids[0])}><Icon name="close" /></button>
      </div>
      <div className="multi">
        <div className="multi-names">
          {blocks.map((b) => (
            <span key={b.id} className="multi-name">
              <span className={`led small${b.on ? ' on' : ''}`} style={{ '--led': gearInfo(b.gear)?.color } as React.CSSProperties} />
              {gearTitle(b).name}
            </span>
          ))}
        </div>
        <div className="multi-actions">
          <button className="btn" onClick={() => A.setBlocksOn(ids, true)}>
            모두 켜기
          </button>
          <button className="btn" onClick={() => A.setBlocksOn(ids, false)}>
            모두 끄기
          </button>
          <button className="btn" onClick={() => A.copyBlocks()}>
            복사
          </button>
          <button className="btn" onClick={() => A.duplicate()}>
            복제
          </button>
          <button className="btn" onClick={() => A.removeSelected()}>
            빼기
          </button>
        </div>
      </div>
    </section>
  )
}
