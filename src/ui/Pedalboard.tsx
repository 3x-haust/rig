import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import * as A from '../app/actions'
import { playingPreset, selection, useApp } from '../app/store'
import { blockParams, captionName, gearInfo, pedalNames } from '../gear/model'
import { fmt } from '../gear/format'
import type { Block } from '../model/types'
import { blockMenu, chooseBlock, dragBlock } from './Stage'
import { menuFromEvent } from './ContextMenu'
import { useDrag } from './drag'
import { PhotoGear } from './PhotoGear'
import { Icon } from './Icon'
import { mainBypass } from '../gear/params'

interface Place {
  b: Block
  x: number
  y: number
  w: number
  h: number
  ppi: number
}

// Layout in inches. Inputs are on the right, and overflow rows run up the board.
function boardLayout(blocks: Block[], width: number, height: number) {
  const sizes = blocks.map((b) => {
    const g = gearInfo(b.gear)
    const scale = Math.min(1, 5.25 / (g?.heightIn || 5), 7 / (g?.widthIn || 3))
    return { b, w: (g?.widthIn || 3) * scale, h: (g?.heightIn || 5) * scale, scale }
  })
  const count = sizes.length
  const rowCount = count <= 3 || (count <= 7 && width / height > 2.49) || height < 320 ? 1 : Math.max(2, Math.ceil(count / 5))
  const per = Math.ceil(count / rowCount)
  const rows = Array.from({ length: rowCount }, (_, i) => sizes.slice(i * per, (i + 1) * per))
  const widths = rows.map((row) => row.reduce((sum, item) => sum + item.w, 0))
  const tight = height < 420 || width < 850
  const span = Math.max(8, ...rows.map((row, i) => widths[i] + (row.length + 1) * (tight ? 1.03 : 1.38)))
  const depth = rowCount * 6.42 + 0.56
  const margin = tight ? 32 : 62
  const unit = Math.max(21, Math.min((width - margin) / span, (height - (tight ? 28 : 48)) / depth, 84))
  const W = Math.round(Math.min((span + 1.6) * unit, Math.max(span * unit, width - margin)))
  const H = Math.round(depth * unit)
  const items: Place[] = []
  rows.forEach((row, r) => {
    const gap = (W - widths[r] * unit) / (row.length + 1)
    let x = W
    for (const item of row) {
      const w = Math.round(item.w * unit),
        h = Math.round(item.h * unit)
      x -= gap + w
      items.push({
        b: item.b,
        x: Math.round(x),
        y: Math.round(H - (r + 0.5) * 6.42 * unit - 0.42 * unit - h / 2),
        w,
        h,
        ppi: item.scale * unit,
      })
    }
  })
  return { items, W, H, unit, rowCount, per }
}

function Leads({ plan }: { plan: ReturnType<typeof boardLayout> }) {
  const { W, H, unit, items, per } = plan
  const prefix = useId().replace(/[^A-Za-z0-9]/g, '')
  const plug = (p: Place, side: number) => {
    const rear = p.b.gear === 'strymon-bigsky'
    const jack = p.b.gear === 'darkglass-microtubes-b7k' ? 0.61 : p.b.gear === 'mxr-m87' ? 0.48 : 0.397
    const x = rear ? p.x + p.w * (side > 0 ? 0.8 : 0.38) : p.x + (side > 0 ? p.w : 0)
    const y = rear ? p.y : p.y + jack * p.h
    return { x, y, dx: rear ? 0 : side, dy: rear ? -1 : 0, angle: rear ? -90 : side > 0 ? 0 : 180 }
  }
  const wires: string[] = []
  const power: string[] = []
  const ports: { x: number; y: number }[] = []
  const jacks: ReturnType<typeof plug>[] = []
  items.forEach((p, i) => {
    const input = plug(p, 1),
      output = plug(p, -1)
    jacks.push(input, output)
    for (const j of [input, output]) {
      const endX = j.x + j.dx * unit * 0.46,
        endY = j.y + j.dy * unit * 0.46
      const next = j === output ? items[i + 1] : undefined
      if (next && (i + 1) % per !== 0) {
        const dest = plug(next, 1)
        const x = dest.x + dest.dx * unit * 0.46,
          y = dest.y + dest.dy * unit * 0.46
        const bend = unit * (i % 2 === 0 ? 1.42 : 1.05)
        wires.push(
          dest.dy
            ? `M ${endX} ${endY} C ${endX - unit * 0.38} ${endY + unit * 0.62} ${x + unit * 1.2} ${y - unit * 0.75} ${x} ${y}`
            : `M ${endX} ${endY} C ${endX} ${endY + bend} ${x} ${y + bend} ${x} ${y}`,
        )
      } else if (j === output || i % per === 0) {
        const rail = H - ((Math.floor(i / per) + 0.5) * H) / plan.rowCount
        if (!j.dy) ports.push({ x: endX + j.dx * unit * 0.52, y: rail + 0.16 * unit })
        wires.push(
          j.dy
            ? `M ${endX} ${endY} Q ${endX - unit * 0.9} ${endY - unit * 0.32} ${endX - unit * 1.23} ${p.y + unit * 0.35}`
            : `M ${endX} ${endY} C ${endX} ${endY + unit * 1.5} ${endX + j.dx * unit * 0.52} ${rail + unit * 1.1} ${endX + j.dx * unit * 0.52} ${rail + 0.16 * unit}`,
        )
      }
    }
    if (p.b.gear.startsWith('boss-')) {
      const x = p.x + p.w / 2
      power.push(`M${x} ${p.y + 3} c 0 ${-unit * 0.96} ${-unit * 1.24} ${-unit * 0.62} ${-unit * 1.21} ${unit * 0.23}`)
    }
  })
  return (
    <svg aria-hidden="true" className="wiring" width={W} height={H}>
      <defs>
        <linearGradient id={prefix + 'metal'} x2="0%" y2="100%">
          <stop stopColor="#151414" />
          <stop offset=".2" stopColor="#96928b" />
          <stop offset=".34" stopColor="#f0ebdd" />
          <stop offset=".5" stopColor="#706b63" />
          <stop offset=".8" stopColor="#272729" />
          <stop offset="1" stopColor="#8f8c84" />
        </linearGradient>
        <radialGradient id={prefix + 'cap'} cx=".37" cy=".22" r=".85">
          <stop stopColor="#5a5a59" />
          <stop offset=".46" stopColor="#28292b" />
          <stop offset=".85" stopColor="#111214" />
          <stop offset="1" stopColor="#030304" />
        </radialGradient>
        <g id={prefix + 'plug'}>
          <rect x="-3" y="-6" width="17" height="12" fill={`url(#${prefix}metal)`} rx="1" />
          <rect x="4" y="-7" width="2" height="14" fill="#151517" />
          <rect x="7" y="-7" width="4" height="14" fill={`url(#${prefix}metal)`} />
          <circle cx="18.5" cy="0" r="10" fill={`url(#${prefix}cap)`} stroke="#08090a" />
          <circle cx="18.5" cy="0" r="5.9" fill="none" stroke="#ffffff21" />
          <circle cx="18.5" cy="0" r="2.3" fill="#171819" />
        </g>
      </defs>
      <g fill="none" strokeLinecap="round">
        {ports.map((port, i) => (
          <ellipse key={i} cx={port.x} cy={port.y} rx={unit * 0.18} ry={unit * 0.16} stroke="#232326" fill="#020203" />
        ))}
        {power.map((d, i) => (
          <g key={i}>
            <path d={d} stroke="#050506" strokeWidth={unit * 0.14} />
            <path d={d} stroke="#393a3d" strokeWidth={unit * 0.038} transform="translate(0 -.9)" />
          </g>
        ))}
        {wires.map((d, i) => (
          <g key={i}>
            <path d={d} stroke="#0009" strokeWidth={unit * 0.25} transform="translate(1 3)" />
            <path d={d} stroke="#08090b" strokeWidth={unit * 0.211} />
            <path d={d} stroke="#1e2023" strokeWidth={unit * 0.145} transform="translate(-.6 -1)" />
            <path d={d} stroke="#525353" strokeWidth={unit * 0.036} transform="translate(-.7 -1.8)" />
          </g>
        ))}
      </g>
      {jacks.map((j, i) => (
        <use key={i} href={'#' + prefix + 'plug'} transform={`translate(${j.x} ${j.y}) rotate(${j.angle}) scale(${unit / 40})`} />
      ))}
    </svg>
  )
}

export function Pedalboard({ blocks, width, height }: { blocks: Block[]; width: number; height: number }) {
  const preset = useApp(playingPreset)
  const sel = useApp(selection)
  const drag = useDrag()
  const target = drag?.target
  const room = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = room.current
    if (!el || (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)) return
    const selected = el.querySelector<HTMLElement>('.stomp[data-focus="true"]')
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [sel, width, height, blocks.length])
  const [reading, setReading] = useState<{ id: string; text: string } | null>(null)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  function adjust(b: Block, id: string, value: number, group: string) {
    A.setParam(b.id, id, value, group)
    const d = blockParams(b).defs.find((param) => param.id === id)
    if (!d) return
    const val = fmt(d, value)
    const text = d.label + ' ' + val
    setReading({ id: b.id, text: text.length <= 13 ? text : val })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setReading(null), 850)
  }
  const plan = boardLayout(blocks, width, height)
  const { W, H, unit, rowCount, items } = plan
  return (
    <section
      ref={room}
      className="board-room"
      style={{ height }}
      aria-label="페달보드"
      onClick={(e) => {
        if (!(e.target as Element).closest('.stomp,button')) A.select(preset.amp.id)
      }}
    >
      <div className="pedal-bank" style={{ width: W, height: H }}>
        {Array.from({ length: rowCount * 2 }, (_, i) => (
          <div className="board-slat" key={i} style={{ top: ((i + 0.09) * H) / (rowCount * 2), height: (0.83 * H) / (rowCount * 2) }} />
        ))}
        <Leads plan={plan} />
        {items.map(({ b, x, y, w, h, ppi }, i) => {
          const label = pedalNames[b.caption ?? b.gear] || b.caption || captionName(b)
          const zone = preset.pre.includes(b) ? 'pre' : 'post'
          const index = preset[zone].indexOf(b)
          const replacing = target?.kind === 'block' && target.id === b.id
          const gap = target?.kind === 'gap' && target.zone === zone ? target.at : -1
          const mark = gap === index ? 'before' : gap === index + 1 && !items.some(item => item.b === preset[zone][gap]) ? 'after' : undefined
          const toggle = () => A.toggleBlocks([b.id])
          const pedal = gearInfo(b.gear)?.pedal
          const foot = pedal && [...mainBypass(pedal)].find((c) => c.type === 'footswitch')
          const switchWidth = Math.max(40, (foot?.w ?? (foot?.d ? 0.3 : 0.8)) * w)
          const switchHeight = Math.max(36, (foot?.h ?? 0.3) * h)
          const switchX = Math.max(0, Math.min(w - switchWidth, (foot?.x ?? 0.5) * w - switchWidth / 2))
          const switchY = Math.max(0, Math.min(h - switchHeight, (foot?.y ?? 0.76) * h - switchHeight / 2))
          return (
            <div key={b.id} className="stomp" style={{ left: x, top: y, width: w, height: h }} data-focus={sel.includes(b.id)} data-on={b.on}
              data-slot={zone} data-block={b.id} data-index={index} data-drop={'block:' + b.id}
              data-replace={replacing} data-gap-mark={mark} data-dragging={drag?.payload.kind === 'block' && drag.payload.id === b.id}
              onContextMenu={e => { A.select(b.id); menuFromEvent(e, blockMenu(b, zone)) }}>
              <div
                className="pedal-photo"
                onPointerDown={e => {
                  if (!(e.target as Element).closest('button,[role="slider"]')) dragBlock(e, b)
                }}
              >
                <PhotoGear block={b} board ppi={ppi} onParam={(id, v, g) => adjust(b, id, v, g)} onToggle={toggle} />
                <button
                  className="pedal-switch"
                  role="switch"
                  aria-checked={b.on}
                  aria-label={label}
                  onClick={toggle}
                  style={{ left: switchX, top: switchY, width: switchWidth, height: switchHeight }}
                />
              </div>
              <button
                className="tape"
                aria-label={label + ' 조절'}
                aria-pressed={sel.includes(b.id)}
                data-tip={label + ' 조절 · 끌어서 순서 바꾸기'}
                data-reading={reading?.id === b.id}
                style={{
                  top: h + unit * 0.04,
                  fontSize: Math.max(11, Math.min(15, unit * 0.34)),
                  transform: `translateX(-50%) rotate(${[-2, 1, -1.5, 1.5, -1, 2][i % 6]}deg)`,
                }}
                onPointerDown={e => dragBlock(e, b)}
                onClick={e => { if (e.detail === 0) chooseBlock(b, e) }}
              >
                {reading?.id === b.id ? reading.text : label}
              </button>
            </div>
          )
        })}
        {!blocks.length && (
          <button className="btn add-stomp" onClick={() => A.openSlot({ kind: 'insert', zone: 'pre', at: 0 })}>
            <Icon name="plus" />
            페달 추가
          </button>
        )}
      </div>
    </section>
  )
}
