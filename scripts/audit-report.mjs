// Writes docs/research/controls-audit.md from `rig audit` results.
// node scripts/audit-report.mjs <after.json> [before.json] [out.md]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const after = JSON.parse(readFileSync(process.argv[2] ?? join('target/audit/after.json'), 'utf8'))
const before = process.argv[3] && process.argv[3] !== '-' ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : null
const out = process.argv[4] ?? resolve(root, 'docs/research/controls-audit.md')

if (before) {
  const inert = new Map(after.flatMap((it) => it.controls.filter((c) => c.inert).map((c) => [`${it.id}|${c.id}`, c.inert])))
  for (const it of before) for (const c of it.controls) c.inert = inert.get(`${it.id}|${c.id}`) ?? null
}

function join(p) {
  return resolve(root, p)
}

const isSwitch = (c) => c.type === 'switch' || c.type === 'button' || c.type === 'footswitch' || c.positions > 5
const group = (it) => (it.kind === 'amp' ? 'amp' : it.family ?? it.category)

function reason(it, c) {
  if (c.error) return `render error: ${c.error}`
  if (it.kind === 'amp') return `amp: ${c.role} not applied around the capture`
  if (it.sound !== 'circuit') return `capture: not wired to the capture or around it`
  if (it.family === 'thru') return 'no DSP family (sound passes through)'
  if (/synth|pitch|octave/.test(it.category) && it.family === 'octave') return `${it.category} pedal rendered by the octave family`
  if (isSwitch(c)) return `positions do nothing (${c.role})`
  if (c.role === 'character') return 'unknown knob (generic tilt)'
  return `role ${c.role} not used by the family`
}

function tally(res) {
  let live = 0
  let dead = 0
  let near = 0
  let inert = 0
  let dependent = 0
  for (const it of res)
    for (const c of it.controls) {
      if (c.inert) inert++
      else if (c.verdict === 'live') {
        live++
        if (c.with) dependent++
      } else if (c.verdict === 'near-dead') near++
      else dead++
    }
  return { live, dead, near, inert, dependent, total: live + dead + near }
}

const fmt = (t) => `${t.live}/${t.total} live (${((100 * t.live) / Math.max(1, t.total)).toFixed(1)} %), ${t.near} near-dead, ${t.dead} dead; ${t.inert} inert by design`

const lines = []
const a = tally(after)
lines.push('# Photo control audit')
lines.push('')
lines.push('Every control of every pedal and amp with photo controls, rendered natively through the chain the app builds (`scripts/audit-specs.mjs` → `rig audit`, `scripts/audit-report.mjs` writes this page).')
lines.push('')
lines.push('- Input: 2 s of plucked notes and chords, a 0.75 s log sine sweep (40 Hz–12 kHz), then 1.25 s of one quiet note dying away (from −24 dB, so gates and envelope controls have something to act on, and tails show); 48 kHz. The "before" run had silence there instead.')
lines.push('- Each control is swept min → max (5 points, or every position of a switch/selector) with the others at their defaults.')
lines.push('- A control is **live** when two of its positions differ by at least −20 dB (residual relative to the louder render; a 1 dB level change gives about −19 dB), measured separately over the notes, the sweep and the quiet note and taking the largest. −20 to −40 dB is **near-dead**, below is **dead**. The "before" run measured the whole signal at once; the line "after, whole-signal measure" applies that older measure to the new run so the two can be compared.')
lines.push('- Controls that only matter with another control moved (a mid frequency with the mid at noon, a channel-2 knob on channel 1) are retried with each other control at its ends; those count as live and are marked "with …".')
lines.push('- **Inert** controls do nothing to the sound on the real unit either (power, standby, presets, tuner display, MIDI). The app shows them as fixed.')
lines.push('- The sound path is the one the app uses: the pedal\'s circuit family, or its capture with the remaining controls around it; amps use their (or the nearest) capture.')
lines.push('')
lines.push('## Totals')
lines.push('')
if (before) lines.push(`- Before: ${fmt(tally(before))}`)
lines.push(`- ${before ? 'After' : 'Now'}: ${fmt(a)}`)
if (before) {
  const whole = after.map((it) => ({ ...it, controls: it.controls.map((c) => (c.inert || c.whole_db == null ? c : { ...c, verdict: c.whole_db >= -20 ? 'live' : c.whole_db >= -40 ? 'near-dead' : 'dead' })) }))
  lines.push(`- After, whole-signal measure: ${fmt(tally(whole))}`)
}
lines.push(`- Live only together with another control: ${a.dependent}`)
lines.push('')

function deadList(res, title) {
  const byGroup = new Map()
  for (const it of res)
    for (const c of it.controls) {
      if (c.inert || c.verdict === 'live') continue
      const g = group(it)
      const r = reason(it, c)
      if (!byGroup.has(g)) byGroup.set(g, new Map())
      const m = byGroup.get(g)
      if (!m.has(r)) m.set(r, [])
      m.get(r).push(`${it.id} ${c.label || c.id} (${c.verdict}, ${c.diff_db} dB)`)
    }
  lines.push(`## ${title}`)
  lines.push('')
  if (!byGroup.size) {
    lines.push('None.')
    lines.push('')
    return
  }
  for (const [g, m] of [...byGroup].sort((x, y) => x[0].localeCompare(y[0]))) {
    const n = [...m.values()].reduce((s, l) => s + l.length, 0)
    lines.push(`### ${g} (${n})`)
    lines.push('')
    for (const [r, list] of [...m].sort((x, y) => y[1].length - x[1].length)) {
      lines.push(`- ${r} (${list.length}): ${list.join('; ')}`)
    }
    lines.push('')
  }
}

deadList(after, before ? 'Dead or near-dead now' : 'Dead or near-dead controls')

const inertBy = new Map()
for (const it of after)
  for (const c of it.controls) {
    if (!c.inert) continue
    if (!inertBy.has(c.inert)) inertBy.set(c.inert, [])
    inertBy.get(c.inert).push(`${it.id} ${c.label || c.id}`)
  }
lines.push('## Inert by design')
lines.push('')
for (const [r, list] of [...inertBy].sort((x, y) => y[1].length - x[1].length)) lines.push(`- ${r} (${list.length}): ${list.join('; ')}`)
lines.push('')

if (before) deadList(before, 'Before the fixes')

writeFileSync(out, lines.join('\n'))
console.log(`wrote ${out}: ${fmt(a)}`)
