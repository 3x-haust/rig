import { useEffect, useRef } from 'react'
import * as A from '../app/actions'
import { currentPreset, selection, setUi, useApp } from '../app/store'
import { blockParams, gearInfo, gearTitle, irName, soundLabel, valueOf } from '../gear/model'
import { inertReason } from '../gear/params'
import { SOUNDS, capturesOf, type CatalogSound } from '../gear/catalog'
import { fmt } from '../gear/format'
import type { ParamDef } from '../gear/types'
import { modelInfo } from '../engine/sync'
import { findBlock, slotOf, type Block } from '../model/types'
import { isTauri } from '../platform'
import { Knob } from './Knob'
import { PhotoGear } from './PhotoGear'
import { CabStage } from './CabMic'
import { MIC_PARAMS, micValue } from '../gear/cabSpeakers'
import { Icon } from './Icon'
import { menuFromEvent } from './ContextMenu'
import { blockMenu } from './Stage'
import { SoundPopover } from './SoundPopover'
import type { Layout } from './App'

const isSwitch = (d: ParamDef) => d.kind === 'switch' || d.kind === 'button' || d.kind === 'mini'

export function Editor({ layout }: { layout: Layout }) {
  const p = useApp((s) => currentPreset(s))
  const sel = useApp((s) => selection(s))
  const popover = useApp((s) => s.ui.popover)
  useApp((s) => s.engine.report)
  const block = findBlock(p, sel[0]) ?? p.amp
  const zone = slotOf(p, block.id) ?? 'amp'

  if (sel.length > 1) return <MultiEditor ids={sel} layout={layout} />

  const t = gearTitle(block)
  const g = gearInfo(block.gear)
  const color = g?.color ?? t.color
  const kind = g?.kind ?? 'pedal'

  return (
    <section id="region-editor" className="editor" style={{ height: layout.editH }} aria-label="편집 패널">
      <div className="ed-head">
        <button className="toggle" role="switch" aria-checked={block.on} aria-label={`${t.name} ${block.on ? '켜짐' : '꺼짐'}`} data-tip="켜기/끄기" data-key="B" onClick={() => A.toggleBlocks([block.id])} />
        <span className={`led${block.on ? ' on' : ''}`} style={{ '--led': color } as React.CSSProperties} />
        <span className="ed-sub">{t.subKo}</span>
        {t.brand && <span className="ed-brand">{t.brand}</span>}
        <span className="ed-model">{t.name}</span>
        <div className="chip-wrap">
          <button className="chip disp" aria-haspopup="dialog" aria-expanded={popover === 'sound'} onClick={() => setUi({ popover: popover === 'sound' ? null : 'sound' })} disabled={kind === 'cab'}>
            {soundLabel(block)}
          </button>
          {popover === 'sound' && kind !== 'cab' && <SoundPopover block={block} />}
        </div>
        <div className="ed-actions">
          {zone === 'amp' && isTauri && <button className="btn" onClick={() => setUi({ sheet: { kind: 'referenceTone' } })}>톤 맞추기…</button>}
          {kind !== 'cab' && (
            <button className="btn" onClick={() => setUi({ popover: popover === 'sound' ? null : 'sound' })}>
              소리 고르기
            </button>
          )}
          <button className="btn" data-key="R" data-tip="장비 바꾸기" onClick={() => A.openSlot({ kind: 'replace', id: block.id })}>
            장비 바꾸기
          </button>
          <button className="btn icon" aria-label="더 보기" onClick={(e) => menuFromEvent(e, blockMenu(block, zone))}>
            <Icon name="more" />
          </button>
        </div>
      </div>
      <div className="ed-body" style={{ height: layout.editH - 44 }}>
        {!layout.short && (kind === 'cab' ? <CabStage block={block} layout={layout} /> : <BigPhoto block={block} layout={layout} />)}
        {kind === 'cab' ? <CabControls block={block} layout={layout} /> : <KnobArea block={block} layout={layout} />}
      </div>
    </section>
  )
}

function BigPhoto({ block, layout }: { block: Block; layout: Layout }) {
  const g = gearInfo(block.gear)
  const cellW = layout.wide ? 760 : Math.min(Math.round(layout.mainW * 0.4), 460)
  const cellH = layout.editH - 44 - 32
  if (!g) return <div className="big-photo" style={{ width: cellW }} />
  const ppi = Math.min((cellW - 32) / g.widthIn, cellH / g.heightIn, 180)
  return (
    <div className="big-photo" style={{ width: cellW }}>
      <div className="big-photo-in">
        <PhotoGear block={block} ppi={ppi} onParam={(id, v, grp) => A.setParam(block.id, id, v, grp)} onToggle={() => A.toggleBlocks([block.id])} />
      </div>
    </div>
  )
}

function KnobArea({ block, layout }: { block: Block; layout: Layout }) {
  const bp = blockParams(block, modelInfo(block.id))
  const sound = bp.defs.filter((d) => !inertReason(d.id, bp.roles[d.id] ?? d.id, d.options))
  const knobs = sound.filter((d) => !isSwitch(d))
  const switches = sound.filter(isSwitch)
  const cell = layout.wide ? 112 : 88
  const photoW = layout.short ? 0 : layout.wide ? 760 : Math.min(Math.round(layout.mainW * 0.4), 460)
  const per = Math.max(3, Math.min(layout.wide ? 12 : 8, Math.floor((layout.mainW - photoW - 40) / cell)))
  const dia = layout.wide ? 72 : 52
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
      className="knob-area"
      onWheel={(e) => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 30 && !(e.target as Element).closest('[role="slider"]')) setPage(page + Math.sign(e.deltaX))
      }}
    >
      <div className="knob-row" role="group" aria-label={`${name} 노브`} style={{ '--cell': `${cell}px` } as React.CSSProperties}>
        {pages[page].map((d) => (
          <Knob key={d.id} def={d} value={valueOf(block, d)} onChange={(v, grp) => A.setParam(block.id, d.id, v, grp)} name={name} size={dia} />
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

function SwitchControl({ d, value, onChange }: { d: ParamDef; value: number; onChange: (v: number) => void }) {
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

function CabControls({ block, layout }: { block: Block; layout: Layout }) {
  const irs = cabIrs(block)
  const bp = blockParams(block)
  const t = gearTitle(block)
  const user = block.ir?.startsWith('file:') ? block.ir : null
  const pickFile = async () => {
    if (!isTauri) return
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({ multiple: false, filters: [{ name: 'IR', extensions: ['wav'] }] })
    if (!path) return
    const { dropFiles } = await import('../app/files')
    await dropFiles([String(path)], { kind: 'block', id: block.id })
  }
  return (
    <div className="cab-controls">
      <div className="ir-list disp" role="listbox" aria-label="IR" style={{ maxHeight: layout.editH - 44 - 32 - 40 }}>
        {user && (
          <button role="option" aria-selected className="ir-row">
            <span>{irName(user)}</span>
            <span className="faint">내 IR</span>
          </button>
        )}
        {irs.map((s) => (
          <button key={s.id} role="option" aria-selected={block.ir === s.id} className="ir-row" onClick={() => A.setSound(block.id, undefined, s.id)}>
            <span>{[s.model, s.settings].filter(Boolean).join(' · ') || s.id}</span>
            <span className="faint">{s.author}</span>
          </button>
        ))}
        {!irs.length && !user && <p className="faint pad">이 캐비닛에 맞는 IR이 없어요.</p>}
      </div>
      <button className="btn small ghost" onClick={() => void pickFile()}>
        내 IR 파일…
      </button>
      <div className="knob-row" style={{ '--cell': `${layout.wide ? 112 : 88}px` } as React.CSSProperties}>
        {MIC_PARAMS.map((d) => (
          <Knob key={d.id} def={d} value={micValue(block, d.id)} onChange={(v, grp) => A.setCabMic({ [d.id]: v }, grp)} name={t.name} size={layout.wide ? 72 : 52} />
        ))}
        <span className="knob-gap" />
        {bp.defs.map((d) => (
          <Knob key={d.id} def={d} value={valueOf(block, d)} onChange={(v, grp) => A.setParam(block.id, d.id, v, grp)} name={t.name} size={layout.wide ? 72 : 52} />
        ))}
      </div>
    </div>
  )
}

function MultiEditor({ ids, layout }: { ids: string[]; layout: Layout }) {
  const p = useApp((s) => currentPreset(s))
  const blocks = ids.map((id) => findBlock(p, id)).filter((b): b is Block => Boolean(b))
  return (
    <section id="region-editor" className="editor" style={{ height: layout.editH }} aria-label="편집 패널">
      <div className="ed-head">
        <span className="ed-model">블록 {blocks.length}개 골라짐</span>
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
