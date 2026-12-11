import { ensureGear, PEDAL_BY_ID } from '../gear/catalog'
import { DRIVE } from '../gear/params'
import { blockParams, gearTitle } from '../gear/model'
import { fillStomps, makeBlock } from '../model/ops'
import { MAX_POST, MAX_PRE, type Block, type Preset } from '../model/types'
import { referenceChain } from './sync'

type Controls = Record<string, number>
interface Pedal { gear: string; zone: 'pre' | 'post'; values: Controls }
interface Recipe { name: string; amp?: Controls; cab?: Controls; pedals?: Pedal[]; clean?: boolean }

const pedal = (gear: string, zone: 'pre' | 'post', values: Controls): Pedal => ({ gear, zone, values })
const drive = pedal('ibanez-ts9', 'pre', { drive: 4, tone: 5.5, level: 6 })
const echo = pedal('boss-dd3', 'post', { feedback: 3, time: 4, level: 2.5 })
const recipes: Recipe[] = [
  { name: '클린', clean: true, amp: { gain: 3, treble: 5.5 } },
  { name: '앰프 크런치', amp: { gain: 7.5, mid: 6.5, bass: 4 } },
  { name: '근접 마이킹', cab: { micX: 0, micCm: 4, highcut: 9500 } },
  { name: '가장자리 마이킹', cab: { micX: 65, micCm: 10, highcut: 7400 } },
  { name: '컴프레서', pedals: [pedal('mxr-m102', 'pre', { sustain: 5, level: 5.5 })] },
  { name: '오버드라이브', pedals: [drive], amp: { gain: 4.5, mid: 6 } },
  { name: '리드 드라이브', pedals: [{ ...drive, values: { drive: 7.5, tone: 6, level: 6 } }], amp: { gain: 7 } },
  { name: '디스토션', pedals: [pedal('proco-rat-2', 'pre', { gain: 7, filter: 4, volume: 5.5 })] },
  { name: '코러스', pedals: [pedal('boss-ce2w', 'post', { rate: 3, depth: 6 })] },
  { name: '딜레이', pedals: [echo] },
  { name: '리버브', pedals: [pedal('ehx-holy-grail-nano', 'post', { reverb: 3.5 })] },
  { name: '리드와 딜레이', pedals: [drive, echo], amp: { gain: 6, mid: 6 } },
]

function tune(block: Block, controls: Controls, changes: string[]) {
  const { defs, roles } = blockParams(block)
  const values = { ...block.values }
  const edits: string[] = []
  for (const [role, wanted] of Object.entries(controls)) {
    if (role === 'micX' || role === 'micCm') {
      const old = values[role] ?? (role === 'micX' ? 0 : 2)
      if (old !== wanted) edits.push((role === 'micX' ? '마이크 위치 ' : '거리 ') + wanted + (role === 'micX' ? '%' : ' cm'))
      values[role] = wanted
      continue
    }
    const d = defs.find((p) => p.id === role) ?? defs.find((p) => roles[p.id] === role)
    if (!d) continue
    const value = Math.max(d.min, Math.min(d.max, wanted))
    if ((values[d.id] ?? d.default) !== value) edits.push(d.label + ' ' + value)
    values[d.id] = value
  }
  if (edits.length) changes.push(gearTitle(block).name + ' · ' + edits.join(', '))
  return { ...block, values }
}

export type MatchMode = 'pedals' | 'free'
const edgeMic = { micX: 65, micCm: 10, highcut: 7400 }
const closeMic = { micX: 0, micCm: 4, highcut: 9500 }

export async function rigChoices(p: Preset, mode: MatchMode = 'pedals') {
  await ensureGear(recipes.flatMap((r) => r.pedals?.map((s) => s.gear) ?? []))
  const base = { name: '현재 리그', preset: p, changes: [] as string[], pedalIds: [] as string[], spec: referenceChain(p) }
  const choices = mode === 'free' ? [base] : []
  const pedalRecipes = recipes.filter(r => r.pedals?.length)
  const candidates = mode === 'free' ? recipes : pedalRecipes
  const micVariants = p.cab.on && p.cab.ir ? pedalRecipes.slice(0, 16 - candidates.length - choices.length).map((r, i) => ({
    ...r, name: r.name + (i % 2 ? ' · 근접 마이킹' : ' · 가장자리 마이킹'), cab: i % 2 ? closeMic : edgeMic,
  })) : []
  for (const r of [...candidates, ...micVariants]) {
    let q = { ...p }
    const changes: string[] = []
    if (r.clean) {
      q.pre = p.pre.map((b) => {
        const family = blockParams(b).family
        if (!b.on || !family || !DRIVE.has(family)) return b
        changes.push(gearTitle(b).name + ' 끄기')
        return { ...b, on: false }
      })
    }
    if (r.amp && p.amp.on) q.amp = tune(p.amp, r.amp, changes)
    if (r.cab && p.cab.on && p.cab.ir) q.cab = tune(p.cab, r.cab, changes)
    const pedalIds: string[] = []
    let eligible = true
    for (const s of r.pedals ?? []) {
      const blocks = q[s.zone]
      const existing = blocks.find((b) => b.gear === s.gear)
      if (!PEDAL_BY_ID.has(s.gear) || (!existing && blocks.length >= (s.zone === 'pre' ? MAX_PRE : MAX_POST))) { eligible = false; break }
      const b = existing ?? makeBlock(s.gear, {}, true, { type: 'circuit' })
      if (!existing || !existing.on) changes.push(gearTitle(b).name + (existing ? ' 켜기' : ' 추가'))
      pedalIds.push(b.id)
      const next = tune({ ...b, on: true }, s.values, changes)
      q = { ...q, stomps: fillStomps(q, b.id), [s.zone]: existing ? blocks.map((x) => x.id === b.id ? next : x) : [...blocks, next] }
    }
    if (!eligible || (!changes.length && !pedalIds.length)) continue
    const spec = referenceChain(q)
    if (pedalIds.some(id => ![...spec.pre, ...spec.post].some(b => b.id === id && b.kind === 'dsp' && b.pedal && b.enabled))) continue
    choices.push({ name: r.name, preset: q, changes, pedalIds, spec })
  }
  return choices
}
