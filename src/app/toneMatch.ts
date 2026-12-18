import { currentPreset, getState, selection } from './store'
import { newGesture, select } from './actions'
import { commit, type PresetCopy } from './edit'
import { call } from '../engine/bridge'
import { rigChoices, type MatchMode } from '../engine/rigChoices'
import { waitForSounds } from '../engine/sync'
import type { Preset, ReferenceTone } from '../model/types'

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

export interface ToneRequest {
  file: string | null
  youtube: string | null
  start: number
  di: string | null
  mode: MatchMode
}

export function toneSession() {
  const s = getState()
  const source = currentPreset(s)
  return { key: s.cur, source, selected: selection(s, source)[0], group: newGesture(), results: [] as ToneProposal[] }
}

export type ToneSession = ReturnType<typeof toneSession>

export function validSession(session: ToneSession, preset: Preset, key: string) {
  return session.key === key && (preset === session.source || session.results.some(r => r.rig === preset))
}

export function copyToneSession(session: ToneSession, event: PresetCopy): ToneSession | null {
  if (!validSession(session, event.original, event.from)) return null
  const source = event.copyOf(session.source)
  return {
    ...session, key: event.to, group: newGesture(), source,
    results: session.results.map(result => ({ ...result, source, rig: event.copyOf(result.rig) })),
  }
}

// All A/B choices for one comparison are a single undo step. Comparing a
// different interval starts from the same original tone without stacking EQs.
export function chooseTone(session: ToneSession, proposal?: ToneProposal) {
  const s = getState()
  if (!validSession(session, currentPreset(s), s.cur)) return false
  const rig = proposal?.rig ?? session.source
  commit('레퍼런스 톤 맞추기', () => rig, { group: session.group })
  select(proposal?.pedalIds[0] ?? session.selected)
  return true
}

let queue = Promise.resolve()

export function compareTone(session: ToneSession, req: ToneRequest, cancelled: () => boolean) {
  const task = queue.then(async () => {
    if (cancelled()) return
    const { source } = session
    const { mode, ...audio } = req
    await waitForSounds(source)
    if (cancelled()) return
    const choices = await rigChoices(source, mode)
    if (!choices.length) throw new Error('페달을 넣을 자리가 없어요. 한 칸을 비운 뒤 다시 비교해 주세요.')
    if (cancelled()) return
    const result = await call('engine_match_reference', {
      spec: choices[0].spec, alternatives: choices.slice(1).map(c => c.spec), ...audio, bass: source.instrument === 'bass',
    })
    if (cancelled()) return
    const ranked = result.ranked.map(({ candidate, tone, beforeDb, afterDb }) => {
      const choice = choices[candidate]
      if (!choice) throw new Error('리그 비교 결과를 확인할 수 없어요.')
      return {
        name: choice.name, pedalIds: choice.pedalIds, changes: choice.changes,
        rig: { ...choice.preset, referenceTone: tone }, source, tone, count: choices.length, beforeDb, afterDb,
      }
    })
    if (!ranked.length) throw new Error('비교할 리그가 없어요.')
    return ranked
  })
  // The native matcher processes one excerpt at a time. Superseded requests
  // never apply and pending work skips directly to the latest interval.
  queue = task.then(() => {}, () => {})
  return task
}
