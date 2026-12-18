import type { Preset } from '../model/types'
import { getState, savedPreset, setState, presetAt } from './store'
import { persist } from './persist'

interface Entry {
  label: string
  before: Preset
  after: Preset
  at: number
  group?: string
}

const LIMIT = 200
const stacks = new Map<string, { undo: Entry[]; redo: Entry[] }>()
const listeners = new Set<() => void>()
let version = 0

const stackOf = (key: string) => {
  let st = stacks.get(key)
  if (!st) {
    st = { undo: [], redo: [] }
    stacks.set(key, st)
  }
  return st
}

export function moveHistory(keyMap: (key: string) => string) {
  const saved = [...stacks]
  stacks.clear()
  for (const [key, history] of saved) stacks.set(keyMap(key), history)
  bump()
}

export function resetHistory(key: string) {
  if (stacks.delete(key)) bump()
}

export interface PresetCopy {
  from: string
  to: string
  original: Preset
  copyOf: (p: Preset) => Preset
}

const copies = new Set<(event: PresetCopy) => void>()

export function onPresetCopy(listener: (event: PresetCopy) => void) {
  copies.add(listener)
  return () => { copies.delete(listener) }
}

// Undo and a running tone comparison share the same immutable snapshots.
// Keep their identity intact when a factory sound becomes a user preset.
export function saveHistory(from: string, to: string, original: Preset, copy: Preset, move: boolean) {
  const snapshots = new Map([[original, copy]])
  const copyOf = (p: Preset) => {
    let converted = snapshots.get(p)
    if (!converted) {
      converted = { ...p, id: copy.id, name: copy.name }
      snapshots.set(p, converted)
    }
    return converted
  }
  if (move) {
    const edits = stacks.get(from)
    stacks.delete(to)
    stacks.delete(from)
    if (edits) {
      const adjust = (e: Entry) => ({ ...e, before: copyOf(e.before), after: copyOf(e.after) })
      stacks.set(to, { undo: edits.undo.map(adjust), redo: edits.redo.map(adjust) })
    }
    bump()
  } else resetHistory(to)
  copies.forEach(listener => listener({ from, to, original, copyOf }))
}

const same = (a: Preset | null, b: Preset | null) => JSON.stringify(a) === JSON.stringify(b)

export function writePreset(key: string, p: Preset) {
  const s = getState()
  const saved = savedPreset(s, key)
  const edits = { ...s.edits }
  if (saved && same(saved, p)) delete edits[key]
  else edits[key] = p
  setState({ edits })
  persist('edits')
}

export interface EditOpts {
  group?: string
  silent?: boolean
  key?: string
}

export function commit(label: string, f: (p: Preset) => Preset, opts: EditOpts = {}) {
  const s = getState()
  const key = opts.key ?? s.cur
  const before = presetAt(s, key)
  const after = f(before)
  if (after === before) return
  writePreset(key, after)
  if (opts.silent) return
  const st = stackOf(key)
  const last = st.undo[st.undo.length - 1]
  const now = performance.now()
  if (opts.group && last && last.group === opts.group && now - last.at < (opts.group.startsWith('drag:') ? Infinity : 500)) {
    last.after = after
    last.at = now
    if (last.before === after) st.undo.pop()
  } else {
    st.undo.push({ label, before, after, at: now, group: opts.group })
    if (st.undo.length > LIMIT) st.undo.shift()
  }
  st.redo = []
  bump()
}

export function undo() {
  const key = getState().cur
  const st = stackOf(key)
  const e = st.undo.pop()
  if (!e) return null
  st.redo.push(e)
  writePreset(key, e.before)
  bump()
  return e.label
}

export function redo() {
  const key = getState().cur
  const st = stackOf(key)
  const e = st.redo.pop()
  if (!e) return null
  st.undo.push(e)
  writePreset(key, e.after)
  bump()
  return e.label
}

export function historyLabels() {
  const st = stackOf(getState().cur)
  return { undo: st.undo[st.undo.length - 1]?.label ?? null, redo: st.redo[st.redo.length - 1]?.label ?? null }
}

function bump() {
  version++
  listeners.forEach((f) => f())
}

export const onHistory = (f: () => void) => {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}
export const historyVersion = () => version
