import { soon } from '../engine/soon'
import { call, onMidi } from '../engine/bridge'
import type { KeyCommand } from '../engine/contract'
import { fromT } from '../gear/format'
import { blockParams, gearInfo } from '../gear/model'
import type { ParamDef } from '../gear/types'
import { INSTRUMENT } from '../keys/instruments'
import { chainOf } from '../model/types'
import { modelInfo } from '../engine/sync'
import { quickPreset, setLayerParam, setMaster, setParam, toast } from './actions'
import { persist } from './persist'
import { currentPreset, getState, isPage, setState, setUi } from './store'

export const sendKey = (cmd: KeyCommand) => void call('engine_key', { cmd }).catch(() => undefined)

/** Letter keys in piano order, starting at C. */
export const TYPING = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote']
export const typingLabel = (i: number) => (TYPING[i] === 'Semicolon' ? ';' : TYPING[i] === 'Quote' ? "'" : TYPING[i].slice(3))

const held = new Map<string, number>()

export const typingOn = () => {
  const s = getState()
  return s.instrument === 'keys' && s.settings.typing && !isPage(s.ui.sheet) && !s.ui.sheet
}

export function shiftOctave(d: -1 | 1) {
  setUi((u) => ({ typingBase: Math.max(24, Math.min(96, u.typingBase + d * 12)) }))
}

/** Plays the letter as a note. True when the key belongs to the keyboard. */
export function typeNote(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !typingOn()) return false
  if (e.code === 'KeyZ' || e.code === 'KeyX') {
    if (!e.repeat) shiftOctave(e.code === 'KeyZ' ? -1 : 1)
    return true
  }
  const i = TYPING.indexOf(e.code)
  if (i < 0) return false
  const key = getState().ui.typingBase + i
  if (e.repeat || held.has(e.code) || key > 127) return true
  held.set(e.code, key)
  sendKey({ op: 'on', key, vel: 96 })
  return true
}

function letGo() {
  for (const key of held.values()) sendKey({ op: 'off', key })
  held.clear()
}

export const midiFor = (target: string) => getState().midi.map.find((m) => m.target === target)

export function learn(target: string) {
  setUi({ learning: target })
  toast('MIDI 노브나 슬라이더를 움직이세요')
}

export function unlink(target: string) {
  setState((s) => ({ midi: { ...s.midi, map: s.midi.map.filter((m) => m.target !== target) } }))
  persist('midi')
}

export function setPortOn(name: string, on: boolean) {
  setState((s) => ({ midi: { ...s.midi, off: on ? s.midi.off.filter((n) => n !== name) : [...s.midi.off, name], ports: s.midi.ports.map((p) => (p.name === name ? { ...p, on } : p)) } }))
  void call('midi_set_off', { names: getState().midi.off })
  persist('midi')
}

/** What a linked knob is called, for the settings list. */
export function targetName(target: string) {
  if (target === 'master') return '마스터'
  const at = target.lastIndexOf(':')
  const [of, id] = [target.slice(0, at), target.slice(at + 1)]
  const inst = INSTRUMENT[of as keyof typeof INSTRUMENT]
  const d = inst?.params.find((p) => p.id === id)
  if (inst) return `${inst.name} · ${d?.group && d.group !== '소리' ? d.group + ' ' : ''}${d?.label ?? id}`
  return `${gearInfo(of)?.name ?? of} · ${id.toUpperCase()}`
}

const waiting = new Map<number, number>()

function control(cc: number, value: number) {
  const target = getState().ui.learning
  if (target) {
    setState((s) => ({ midi: { ...s.midi, map: [...s.midi.map.filter((m) => m.target !== target && m.cc !== cc), { cc, target }] } }))
    persist('midi')
    setUi({ learning: null })
    return toast(`CC ${cc}번에 연결했어요`, false, 1800)
  }
  // Controllers send faster than the screen draws.
  const scheduled = waiting.size > 0
  waiting.set(cc, value)
  if (!scheduled) soon(applyControls)
}

function applyControls() {
  const p = currentPreset(getState())
  for (const { cc, target } of getState().midi.map) {
    const value = waiting.get(cc)
    if (value === undefined) continue
    const at = (d: ParamDef) => fromT(d, value / 127)
    const group = `midi:${target}`
    if (target === 'master') setMaster(value ? 40 * Math.log10(value / 127) : -60)
    for (const l of p.layers ?? []) {
      const d = INSTRUMENT[l.kind].params.find((x) => `${l.kind}:${x.id}` === target)
      if (d) setLayerParam(l.id, d.id, at(d), group)
    }
    for (const b of chainOf(p)) {
      if (!target.startsWith(b.gear + ':')) continue
      const d = blockParams(b, modelInfo(b.id)).defs.find((x) => `${b.gear}:${x.id}` === target)
      if (d) setParam(b.id, d.id, at(d), group)
    }
  }
  waiting.clear()
}

export function installKeyboard() {
  window.addEventListener('keyup', (e) => {
    const key = held.get(e.code)
    if (key === undefined) return
    held.delete(e.code)
    sendKey({ op: 'off', key })
  })
  // macOS sends no keyup for letters pressed together with Command.
  window.addEventListener('keydown', (e) => (e.metaKey || e.ctrlKey) && letGo())
  window.addEventListener('blur', letGo)
  void onMidi((e) => {
    if (e.type === 'ports') setState((s) => ({ midi: { ...s.midi, ports: e.ports } }))
    if (e.type === 'control') control(e.cc, e.value)
    if (e.type === 'program') quickPreset(e.program)
  })
  void call('midi_set_off', { names: getState().midi.off }).catch(() => undefined)
  void call('midi_ports').then((ports) => setState((s) => ({ midi: { ...s.midi, ports } }))).catch(() => undefined)
}
