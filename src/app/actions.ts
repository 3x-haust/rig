import { call } from '../engine/bridge'
import { ensureGear, kindOf } from '../gear/catalog'
import { blockParams, captionName } from '../gear/model'
import { INSTRUMENT, layerValue } from '../keys/instruments'
import { makeLayer, mapLayer, uid, cloneBlock, insertBlock, makeBlock, mapBlock, moveBlock, removeBlocks, replaceGear, blankPreset, autoStomps, fillStomps, zoneList, zoneMax } from '../model/ops'
import type { Block, Instrument, KeyKind, Layer, Preset, SoundRef, Zone } from '../model/types'
import { BANK, MAX_LAYERS, USER_SLOTS, bankKey, isStock, chainOf, findBlock, findLayer, isFactory, keyIndex, presetNo, slotOf, stockSlot, stompsOf } from '../model/types'
import { bassParts } from '../model/worshipBass'
import { syncedDelay } from '../model/worship'
import { commit, moveHistory, resetHistory, saveHistory, redo as historyRedo, undo as historyUndo, writePreset } from './edit'
import { homeList, presetRows } from './presets'
import { persist } from './persist'
import { currentPreset, getState, presetAt, savedPreset, selection, setState, setUi, displayName, type FootMode, type Slot, isPage } from './store'
import { isMac } from '../platform'

let toastId = 0
export function toast(text: string, undo: boolean | (() => void) = false, duration = 5000) {
  const id = ++toastId
  setUi({ toast: { id, text, undo } })
  window.setTimeout(() => {
    if (getState().ui.toast?.id === id) setUi({ toast: null })
  }, duration)
}

const say = (() => {
  let el: HTMLElement | null = null
  return (text: string) => {
    el ??= document.getElementById('live')
    if (el) {
      el.textContent = ''
      window.setTimeout(() => el && (el.textContent = text), 30)
    }
  }
})()

export const announce = say

export function select(id: string, mode: 'set' | 'add' | 'range' = 'set') {
  const s = getState()
  const p = currentPreset(s)
  const cur = selection(s, p)
  let next = [id]
  const zone = slotOf(p, id)
  if (mode !== 'set' && (zone === 'pre' || zone === 'post')) {
    const anchor = cur[0]
    if (slotOf(p, anchor) === zone) {
      if (mode === 'add') next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
      else {
        const list = zoneList(p, zone).map((b) => b.id)
        const [a, b] = [list.indexOf(anchor), list.indexOf(id)].sort((x, y) => x - y)
        next = [anchor, ...list.slice(a, b + 1).filter((x) => x !== anchor)]
      }
      if (!next.length) next = [id]
    }
  }
  setState({ sel: { ...s.sel, [s.cur]: next } })
  persist('session')
}

export function selectAll() {
  const s = getState()
  const p = currentPreset(s)
  const ids = stompsOf(p).map((b) => b.id)
  if (ids.length) setState({ sel: { ...s.sel, [s.cur]: ids } })
}

export function stepBlock(d: -1 | 1 | 'first' | 'last') {
  const s = getState()
  const p = currentPreset(s)
  const list = [...(p.layers ?? []), ...chainOf(p)]
  const i = list.findIndex((b) => b.id === selection(s, p)[0])
  const j = d === 'first' ? 0 : d === 'last' ? list.length - 1 : Math.max(0, Math.min(list.length - 1, i + d))
  select(list[j].id)
}

/** Changes where a layer sits or how loud it is. */
export function setLayer(id: string, patch: Partial<Omit<Layer, 'id' | 'values'>>, label: string, group?: string) {
  commit(label, (p) => mapLayer(p, id, (l) => ({ ...l, ...patch })), { group })
}

export function setLayerParam(id: string, param: string, value: number, group?: string) {
  const l = findLayer(currentPreset(getState()), id)
  const d = l && INSTRUMENT[l.kind].params.find((x) => x.id === param)
  if (!l || !d || !Number.isFinite(value) || layerValue(l, d) === value) return
  commit(`${d.label} 바꾸기`, (p) => mapLayer(p, id, (x) => ({ ...x, values: { ...x.values, [param]: value } })), { group: group ?? `p:${id}:${param}` })
}

export function addLayer(kind: KeyKind) {
  const layers = currentPreset(getState()).layers
  if (!layers || layers.length >= MAX_LAYERS) return
  const l = makeLayer(kind)
  commit(`${INSTRUMENT[kind].name} 넣기`, (p) => ({ ...p, layers: [...p.layers!, l] }))
  select(l.id)
}

export function changeLayer(id: string, kind: KeyKind) {
  const l = findLayer(currentPreset(getState()), id)
  if (!l || l.kind === kind) return
  // A new id, so the engine starts a new instrument and lets the old one ring out.
  const next = { ...l, id: uid(), kind, values: {} }
  commit(`${INSTRUMENT[kind].name}로 바꾸기`, (p) => mapLayer(p, id, () => next))
  select(next.id)
}

function copyLayer(id: string) {
  const layers = currentPreset(getState()).layers!
  if (layers.length >= MAX_LAYERS) return toast(`악기는 ${MAX_LAYERS}개까지 겹칠 수 있어요`)
  const i = layers.findIndex((l) => l.id === id)
  const copy = { ...structuredClone(layers[i]), id: uid() }
  commit('복제', (p) => ({ ...p, layers: p.layers!.toSpliced(i + 1, 0, copy) }))
  select(copy.id)
}

export function toggleBlocks(ids = selection(getState())) {
  const p = currentPreset(getState())
  const layer = findLayer(p, ids[0])
  if (layer) {
    setLayer(layer.id, { on: !layer.on }, '켜기/끄기')
    return announce(`${INSTRUMENT[layer.kind].name} ${layer.on ? '꺼짐' : '켜짐'}`)
  }
  const blocks = ids.map((id) => findBlock(p, id)).filter((b): b is Block => Boolean(b))
  if (!blocks.length) return
  const anyOn = blocks.some((b) => b.on)
  const on = blocks.length > 1 ? !anyOn : !blocks[0].on
  commit('켜기/끄기', (q) => blocks.reduce((acc, b) => mapBlock(acc, b.id, (x) => ({ ...x, on })), q))
  const name = blocks.length > 1 ? `블록 ${blocks.length}개` : captionName(blocks[0])
  announce(`${name} ${on ? '켜짐' : '꺼짐'}`)
}

export function setOn(id: string, on: boolean) {
  commit('켜기/끄기', (q) => mapBlock(q, id, (x) => ({ ...x, on })))
}

export function setBlocksOn(ids: string[], on: boolean) {
  commit(on ? '모두 켜기' : '모두 끄기', (q) => ids.reduce((acc, id) => mapBlock(acc, id, (x) => ({ ...x, on })), q))
}

let dragSeq = 0
export const newGesture = () => `drag:${++dragSeq}`

export function setParam(id: string, param: string, value: number, group?: string) {
  if (!Number.isFinite(value)) return
  const p = currentPreset(getState())
  const b = findBlock(p, id)
  if (!b) return
  const d = blockParams(b).defs.find((x) => x.id === param)
  if ((b.values[param] ?? d?.default) === value) return
  commit(`${d?.label ?? param} 바꾸기`, (q) => mapBlock(q, id, (x) => ({ ...x, ...(x.beat && (param === 'mode' || param === 'time') ? { beat: undefined } : {}), values: { ...x.values, [param]: value } })), { group: group ?? `p:${id}:${param}` })
}

export function setCabMic(changes: Record<string, number>, group?: string) {
  commit('캐비닛 마이크', (p) => ({
    ...p, cab: { ...p.cab, values: { ...p.cab.values, ...changes } },
  }), { group })
}

export function resetBlock(id = selection(getState())[0]) {
  const p = currentPreset(getState())
  if (findLayer(p, id)) return commit('처음 값으로', (q) => mapLayer(q, id, (l) => ({ ...l, values: {} })))
  const b = findBlock(p, id)
  if (!b) return
  const fresh = makeBlock(b.gear, {}, b.on, b.sound)
  commit('처음 값으로', (q) => mapBlock(q, id, (x) => ({ ...x, beat: undefined, values: fresh.values })))
}

export function insertGear(gear: string, zone: Zone, at: number, sound?: SoundRef) {
  const p = currentPreset(getState())
  if (zoneList(p, zone).length >= zoneMax(zone)) {
    toast(zone === 'pre' ? '앰프 앞은 12개까지예요' : '앰프 뒤는 8개까지예요')
    return null
  }
  const b = makeBlock(gear, {}, true, sound)
  commit(`${captionName(b)} 넣기`, (q) => {
    const next = insertBlock(q, zone, at, b)
    return { ...next, stomps: fillStomps(next, b.id) }
  })
  select(b.id)
  addRecent(gear)
  return b
}

export function replaceBlock(id: string, gear: string, sound?: SoundRef) {
  const p = currentPreset(getState())
  const b = findBlock(p, id)
  if (!b) return
  const zone = slotOf(p, id)
  const kind = gear === 'box:amp' ? 'amp' : kindOf(gear)
  if (kind !== (zone === 'pre' || zone === 'post' ? 'pedal' : zone)) return
  if (gear === b.gear && !sound) return
  commit(`${captionName(b)} 바꾸기`, (q) => mapBlock(q, id, (x) => replaceGear(x, gear, sound)))
  addRecent(gear)
}

export function removeSelected(ids = selection(getState())) {
  const p = currentPreset(getState())
  const layer = findLayer(p, ids[0])
  if (layer) {
    if (p.layers!.length === 1) return
    commit(`${INSTRUMENT[layer.kind].name} 빼기`, (q) => ({ ...q, layers: q.layers!.filter((l) => l.id !== layer.id) }))
    return toast(`${INSTRUMENT[layer.kind].name} 뺐어요`, true)
  }
  const gone = ids.filter((id) => {
    const z = slotOf(p, id)
    return z === 'pre' || z === 'post'
  })
  if (!gone.length) return
  clearSlot()
  const names = gone.map((id) => captionName(findBlock(p, id)!))
  commit(`${names.length > 1 ? `블록 ${names.length}개` : names[0]} 빼기`, (q) => removeBlocks(q, gone))
  toast(`${names.length > 1 ? `블록 ${names.length}개를` : `${names[0]}를`} 뺐어요`, true)
}

export function moveTo(id: string, zone: Zone, at: number, copy = false) {
  const p = currentPreset(getState())
  const b = findBlock(p, id)
  if (!b) return
  const list = zoneList(p, zone)
  const from = list.indexOf(b)
  if (!copy && from >= 0 && (at === from || at === from + 1)) return
  if ((copy || from < 0) && list.length >= zoneMax(zone)) return toast('페달을 넣을 자리가 없어요')
  if (copy) {
    const c = cloneBlock(b)
    commit(`${captionName(b)} 복사`, (q) => {
      const next = insertBlock(q, zone, at, c)
      return { ...next, stomps: fillStomps(next, c.id) }
    })
    select(c.id)
    return
  }
  commit('순서 바꾸기', (q) => moveBlock(q, id, zone, at))
  select(id)
  const pos = zoneList(currentPreset(getState()), zone).findIndex(x => x.id === id)
  announce(captionName(b) + ' · 앰프 ' + (zone === 'pre' ? '앞' : '뒤') + ' ' + (pos + 1) + '번째')
}

export function duplicate(ids = selection(getState())) {
  if (findLayer(currentPreset(getState()), ids[0])) return copyLayer(ids[0])
  let last: string | null = null
  commit('복제', (q) => {
    let acc = q
    for (const id of ids) {
      const z = slotOf(acc, id)
      if (z !== 'pre' && z !== 'post') continue
      const list = zoneList(acc, z)
      const at = list.findIndex((b) => b.id === id) + 1
      const c = cloneBlock(list[at - 1])
      if (list.length >= zoneMax(z)) continue
      const next = insertBlock(acc, z, at, c)
      acc = { ...next, stomps: fillStomps(next, c.id) }
      last = c.id
    }
    return acc
  })
  if (last) select(last)
  else if (ids.some(id => stompsOf(currentPreset(getState())).some(b => b.id === id))) toast('페달을 넣을 자리가 없어요')
}

let clip: Block[] = []
const CLIP_PREFIX = 'RIG-BLOCKS:'

export function copyBlocks(e?: ClipboardEvent, cut = false) {
  const s = getState()
  const p = currentPreset(s)
  const blocks = selection(s, p).map((id) => findBlock(p, id)).filter((b): b is Block => Boolean(b))
  clip = blocks.map((b) => structuredClone(b))
  const text = CLIP_PREFIX + JSON.stringify(clip)
  if (e?.clipboardData) {
    e.clipboardData.setData('text/plain', text)
    e.preventDefault()
  } else void navigator.clipboard?.writeText(text).catch(() => undefined)
  if (cut) removeSelected(blocks.map((b) => b.id))
}

export function pasteBlocks(e?: ClipboardEvent, settingsOnly = false) {
  const text = e?.clipboardData?.getData('text/plain')
  if (text?.startsWith(CLIP_PREFIX)) {
    try {
      const items: Block[] = JSON.parse(text.slice(CLIP_PREFIX.length))
      if (!Array.isArray(items) || !items.length || items.some(b => typeof b?.gear !== 'string' || !b.values)) return
      clip = items
      e?.preventDefault()
    } catch {
      return
    }
  }
  if (!clip.length || (e && !text?.startsWith(CLIP_PREFIX))) return
  const s = getState()
  const p = currentPreset(s)
  const target = findBlock(p, selection(s, p)[0])
  if (!target) return settingsOnly ? undefined : pasteAt('post', p.post.length)
  const zone = slotOf(p, target.id)!
  if (settingsOnly) {
    const src = clip[0]
    if (src.gear !== target.gear) {
      toast('같은 장비에만 설정을 붙여 넣을 수 있어요')
      return
    }
    commit('설정만 붙여넣기', (q) => mapBlock(q, target.id, (x) => ({ ...x, values: { ...src.values } })))
    return
  }
  if (zone === 'amp' || zone === 'cab') {
    const same = clip.find((b) => kindOf(b.gear) === zone)
    if (same) commit('붙여넣기', (q) => mapBlock(q, target.id, () => ({ ...structuredClone(same), id: target.id })))
    else if (zone === 'amp') pasteAt('pre', p.pre.length)
    else pasteAt('post', 0)
    return
  }
  pasteAt(zone, p[zone].findIndex(b => b.id === target.id) + 1)
}

export const hasClip = () => clip.length > 0

export function pasteAt(zone: Zone, at: number) {
  const fresh = clip.filter(b => kindOf(b.gear) === 'pedal' && b.gear !== 'box:amp').map(cloneBlock)
  if (!fresh.length) return
  const p = currentPreset(getState())
  if (p[zone].length + fresh.length > zoneMax(zone)) return toast('붙여넣을 페달 자리가 부족해요')
  commit('붙여넣기', q => fresh.reduce((acc, b, i) => {
    const next = insertBlock(acc, zone, at + i, b)
    return { ...next, stomps: fillStomps(next, b.id) }
  }, q))
  select(fresh[fresh.length - 1].id)
}

export function undo() {
  const label = historyUndo()
  if (label === '템포') setMetronome({ bpm: currentPreset(getState()).tempo })
  else if (label) followTempo(currentPreset(getState()))
  if (label) announce(`되돌림: ${label}`)
}
export function redo() {
  const label = historyRedo()
  if (label === '템포') setMetronome({ bpm: currentPreset(getState()).tempo })
  else if (label) followTempo(currentPreset(getState()))
  if (label) announce(`다시 함: ${label}`)
}

export function addRecent(gear: string) {
  const s = getState()
  setState({ recents: [gear, ...s.recents.filter((x) => x !== gear)].slice(0, 50) })
  persist('recents')
}

export function toggleFavorite(gear: string) {
  const s = getState()
  setState({ favorites: s.favorites.includes(gear) ? s.favorites.filter((x) => x !== gear) : [...s.favorites, gear] })
  persist('favorites')
}

export function toggleFavPreset(key = getState().cur) {
  const s = getState()
  setState({ favPresets: s.favPresets.includes(key) ? s.favPresets.filter((x) => x !== key) : [...s.favPresets, key] })
  persist('favorites')
}

// A slow catalog shard must not override a newer selection during a sound check.
let loadSequence = 0
export async function loadPreset(key: string, keepList = false) {
  const request = ++loadSequence
  // Practice and tone matching keep playing while presets change. The tuner and settings have nothing to do with one.
  if (getState().ui.tuner || getState().ui.sheet?.kind === 'settings') showBoard()
  const s = getState()
  const p = presetAt(s, key)
  await ensureGear(chainOf(p).map((b) => b.gear)).catch(() => undefined)
  if (request !== loadSequence || getState().cur !== s.cur || presetAt(getState(), key) !== p) return
  clearSlot()
  setState({ cur: key, instrument: p.instrument })
  followTempo(p)
  setUi({ bankView: null, linking: null, ...(keepList ? {} : { popover: null }) })
  persist('session')
  announce(`${presetNo(key)} ${displayName(p)}`)
}

export function presetKeys(): string[] {
  const s = getState()
  const keys: string[] = []
  s.user.forEach((p, i) => (p || `u:${i}` in s.edits) && keys.push(`u:${i}`))
  return keys
}

export function stepPreset(d: -1 | 1) {
  const s = getState()
  const list = presetRows(s)
  if (!list.length) return
  const i = list.findIndex(row => row.key === s.cur)
  const j = i < 0 ? (d === 1 ? 0 : list.length - 1) : (i + d + list.length) % list.length
  void loadPreset(list[j].key, true)
}

export function quickPreset(index: number) {
  const row = presetRows(getState())[index]
  if (row) void loadPreset(row.key, true)
}

function availableName(base: string) {
  const s = getState()
  const taken = new Set(presetKeys().map(k => presetAt(s, k).name))
  let name = base
  for (let i = 2; taken.has(name); i++) {
    const suffix = ' ' + i
    name = base.slice(0, 32 - suffix.length) + suffix
  }
  return name
}

export function savePreset() {
  const s = getState()
  if (isFactory(s.cur)) {
    const slot = firstEmptySlot()
    if (slot < 0) return setUi({ sheet: { kind: 'saveAs', factory: true } })
    saveAs(slot, availableName(currentPreset(s).name), true)
    return
  }
  const p = currentPreset(s)
  const user = [...s.user]
  user[keyIndex(s.cur)] = p
  const edits = { ...s.edits }
  delete edits[s.cur]
  setState({ user, edits })
  persist('presets', true)
  persist('edits', true)
  toast(`‘${p.name}’ 저장`, false, 1600)
}

export function firstEmptySlot() {
  const s = getState()
  return s.user.findIndex((p, k) => !p && !(`u:${k}` in s.edits))
}

export function saveAs(slot: number, name: string, quick = false) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= USER_SLOTS) return
  clearSlot()
  const s = getState()
  const key = 'u:' + slot
  const original = currentPreset(s)
  const p = { ...original, name: name.trim() || '새 프리셋', id: key === s.cur ? original.id : `u${Date.now().toString(36)}` }
  const user = [...s.user]
  user[slot] = p
  const edits = { ...s.edits }
  delete edits[key]
  if (isFactory(s.cur)) delete edits[s.cur]
  saveHistory(s.cur, key, original, p, isFactory(s.cur) || key === s.cur)
  const sel = { ...s.sel, [key]: selection(s) }
  setState({ user, edits, sel, cur: key })
  setUi({
    sheet: quick ? s.ui.sheet : null, popover: null,
    sideTab: 'presets', presetSearch: '', presetFilter: 'mine',
  })
  persist('presets', true)
  persist('edits', true)
  persist('session')
  toast(`내 프리셋에 ‘${p.name}’ 저장`, false, 1800)
}

export function revertPreset(key = getState().cur) {
  const s = getState()
  const saved = savedPreset(s, key)
  if (!saved || !(key in s.edits)) return
  commit('저장한 상태로 되돌리기', () => saved, { key })
  if (s.cur === key && saved.tempo !== currentPreset(s).tempo) followTempo(saved)
}

export function newPreset() {
  const s = getState()
  const slot = firstEmptySlot()
  if (slot < 0) return toast('내 프리셋에 빈칸이 없어요')
  clearSlot()
  const p = { ...blankPreset(s.instrument), name: availableName('새 프리셋') }
  resetHistory('u:' + slot)
  setState({ cur: `u:${slot}` })
  setUi({ sideTab: 'presets', presetFilter: 'mine', presetSearch: '', popover: null, linking: null })
  writePreset(`u:${slot}`, p)
  persist('session')
}

export function renamePreset(key: string, name: string) {
  const s = getState()
  const next = name.trim().slice(0, 32)
  if (!next || isFactory(key) || next === presetAt(s, key).name) return
  commit('프리셋 이름 바꾸기', (p) => ({ ...p, name: next }), { key })
}

export function duplicatePreset(key: string) {
  const s = getState()
  const slot = firstEmptySlot()
  if (slot < 0) return toast('내 프리셋에 빈칸이 없어요')
  const source = presetAt(s, key)
  const p = { ...structuredClone(source), name: availableName(source.name), id: `u${Date.now().toString(36)}` }
  resetHistory('u:' + slot)
  const user = [...s.user]
  user[slot] = p
  setState({ user })
  persist('presets', true)
  toast(`${presetNo(`u:${slot}`)}에 복제했어요`)
}

export function deletePreset(key: string) {
  if (isFactory(key)) return
  const s = getState()
  const rows = presetRows(s)
  const next = rows.filter(row => row.key !== key)
  const position = rows.findIndex(row => row.key === key)
  const user = [...s.user]
  const before = s.edits[key] ?? user[keyIndex(key)]
  if (!before) return
  user[keyIndex(key)] = null
  const edits = { ...s.edits }
  const sel = { ...s.sel }
  delete edits[key]
  delete sel[key]
  resetHistory(key)
  const cur = s.cur === key ? (next[position] ?? next.at(-1))?.key ?? bankKey(s.instrument, 0) : s.cur
  setState({ user, edits, sel, cur, favPresets: s.favPresets.filter(k => k !== key) })
  if (cur !== s.cur) {
    if (!next.length) setUi({ presetFilter: homeList(getState(), s.instrument), presetSearch: '' })
    followTempo(currentPreset(getState()))
  }
  persist('presets', true)
  persist('edits')
  persist('favorites')
  persist('session')
  toast(`‘${before.name}’ 지웠어요`, () => {
    const now = getState()
    const slot = now.user[keyIndex(key)] || now.edits[key] ? firstEmptySlot() : keyIndex(key)
    if (slot < 0) return toast('내 프리셋에 빈칸이 없어요')
    const back = `u:${slot}`
    const users = [...now.user]
    users[slot] = s.user[keyIndex(key)]
    setState({
      user: users,
      edits: s.edits[key] ? { ...now.edits, [back]: s.edits[key] } : now.edits,
      favPresets: s.favPresets.includes(key) ? [...now.favPresets, back] : now.favPresets,
    })
    persist('presets', true)
    persist('edits')
    persist('favorites')
    setUi({ presetFilter: 'mine', presetSearch: '' })
    if (s.cur === key) void loadPreset(back, true)
  })
}

export function movePreset(from: string, to: number) {
  const s = getState()
  if (isFactory(from) || !Number.isInteger(to) || to < 0 || to >= USER_SLOTS) return
  const i = keyIndex(from)
  if (i === to) return
  const user = [...s.user]
  const [p] = user.splice(i, 1)
  user.splice(to, 0, p)
  const keyMap = (k: string) => {
    if (isFactory(k)) return k
    const n = keyIndex(k)
    if (n === i) return `u:${to}`
    if (i < to && n > i && n <= to) return `u:${n - 1}`
    if (i > to && n >= to && n < i) return `u:${n + 1}`
    return k
  }
  const edits = Object.fromEntries(Object.entries(s.edits).map(([k, v]) => [keyMap(k), v]))
  const sel = Object.fromEntries(Object.entries(s.sel).map(([k, v]) => [keyMap(k), v]))
  moveHistory(keyMap)
  setState({ user, edits, sel, cur: keyMap(s.cur), favPresets: s.favPresets.map(keyMap) })
  persist('presets', true)
  persist('favorites')
  persist('session')
  persist('edits')
}

export function setInstrument(inst: Instrument) {
  const s = getState()
  if (s.instrument === inst) return
  ++loadSequence
  setUi({ presetSearch: '', presetFilter: isFactory(s.cur) ? 'factory' : homeList(s, inst), slot: null, popover: null, linking: null })
  setState({ instrument: inst })
  persist('session')
  const p = currentPreset(s)
  if (p.instrument !== inst) {
    if (isFactory(s.cur)) {
      const slot = isStock(s.cur) ? stockSlot(s.cur).slot : 0
      void loadPreset(bankKey(inst, slot < BANK ? slot : 0))
      return
    }
    const keys = presetKeys()
    const i = keys.indexOf(s.cur)
    const order = [...keys.slice(i + 1), ...keys.slice(0, i)]
    const hit = order.find((k) => presetAt(getState(), k).instrument === inst)
    void loadPreset(hit ?? bankKey(inst, 0))
  }
}

export function setFootMode(m: FootMode) {
  setState({ footMode: m })
  setUi({ bankView: null })
  persist('session')
}

export function cycleFootMode() {
  const order: FootMode[] = ['stomp', 'scene', 'preset']
  const s = getState()
  setFootMode(order[(order.indexOf(s.footMode) + 1) % order.length])
}

export function pressFoot(i: number, long = false) {
  const s = getState()
  const p = currentPreset(s)
  if (s.ui.linking !== null) return
  if (s.footMode === 'stomp') {
    const ids = p.stomps[i]
    if (!ids?.length) {
      setUi({ linking: i })
      return
    }
    if (p.momentary[i]) {
      if (s.held.includes(i)) return
      setState({ held: [...s.held, i] })
      return () => {
        const live = getState()
        if (live.cur === s.cur && live.held.includes(i)) setState({ held: live.held.filter(n => n !== i) })
      }
    }
    toggleBlocks(ids)
    return
  }
  if (s.footMode === 'scene') {
    if (long) {
      const scene = Object.fromEntries(stompsOf(p).map((b) => [b.id, b.on]))
      commit(`장면 ${i + 1} 저장`, (q) => ({ ...q, scenes: q.scenes.map((x, k) => (k === i ? scene : x)), scene: i }))
      toast(`장면 ${i + 1}에 지금 켜짐·꺼짐을 저장했어요`)
      return
    }
    loadScene(i)
    return
  }
  const bank = s.ui.bankView ?? Math.floor(keyIndex(s.cur) / BANK)
  const key = isFactory(s.cur) ? bankKey(s.instrument, i) : `u:${bank * BANK + i}`
  void loadPreset(key)
}

export function loadScene(i: number) {
  const p = currentPreset(getState())
  const sc = p.scenes[i]
  if (!sc) {
    toast(`장면 ${i + 1}은 비어 있어요 · 길게 누르면 저장`)
    return
  }
  if (p.scene === i && [...p.pre, ...p.post].every(b => !(b.id in sc) || sc[b.id] === b.on)) return
  const apply = (b: Block) => (b.id in sc ? { ...b, on: sc[b.id] } : b)
  commit(`장면 ${i + 1}`, (q) => ({ ...q, pre: q.pre.map(apply), post: q.post.map(apply), scene: i }), { silent: false })
}

export function bankStep(d: -1 | 1) {
  const s = getState()
  if (s.footMode === 'preset' && isFactory(s.cur)) {
    const order: Instrument[] = ['guitar', 'bass', 'keys']
    setInstrument(order[(order.indexOf(s.instrument) + d + order.length) % order.length])
    return
  }
  if (s.footMode === 'preset') {
    const cur = s.ui.bankView ?? Math.floor(keyIndex(s.cur) / BANK)
    setUi({ bankView: Math.max(0, Math.min(USER_SLOTS / BANK - 1, cur + d)) })
    return
  }
  stepPreset(d)
}

export function linkFoot(i: number, ids: string[]) {
  commit('발 스위치 연결', (p) => ({ ...p, stomps: p.stomps.map((x, k) => (k === i ? (ids.length ? ids : null) : x)) }))
  setUi({ linking: null })
}

const taps: number[] = []
export function tapTempo() {
  const now = performance.now()
  if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0
  taps.push(now)
  if (taps.length > 5) taps.shift()
  if (taps.length < 2) return
  const gaps = taps.slice(1).map((t, i) => t - taps[i])
  const bpm = Math.round(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length))
  setTempo(Math.max(30, Math.min(300, bpm)))
}

function followTempo(p: Preset) {
  const bassSet = p.instrument === 'bass' && bassParts.every((name,i) => p.sceneNames[i] === name)
  if ((bassSet || p.post.some(b => b.beat && b.gear === 'boss-dd8')) && getState().metronome.bpm !== p.tempo) setMetronome({ bpm: p.tempo })
}

export function cycleDelay(id: string) {
  const bpm = getState().metronome.bpm
  commit('딜레이 박자', p => mapBlock({ ...p, tempo: bpm }, id, b => syncedDelay({
    ...b, on: true, beat: b.beat === 1 ? 0.75 : b.beat === 0.75 ? 0.5 : 1,
    values: { ...b.values, mode: 2 },
  }, bpm)))
}

export function setTempo(bpm: number) {
  const s = getState()
  setState({ metronome: { ...s.metronome, bpm } })
  void call('engine_metronome', { settings: getState().metronome })
  commit('템포', (p) => ({ ...p, tempo: bpm, post: p.post.map(b => syncedDelay(b, bpm)) }), { group: 'tempo' })
  persist('session')
}

export function setMetronome(patch: Partial<ReturnType<typeof getState>['metronome']>) {
  const s = getState()
  setState({ metronome: { ...s.metronome, ...patch } })
  void call('engine_metronome', { settings: getState().metronome })
  persist('session')
}

/** Leave the tuner or any tool page. */
export function showBoard() {
  const { tuner, sheet } = getState().ui
  if (tuner) setTuner(false)
  if (isPage(sheet)) setUi({ sheet: null, popover: null })
}

export function setTuner(on: boolean) {
  setUi({ tuner: on, ...(on && isPage(getState().ui.sheet) ? { sheet: null } : {}) })
  void call('engine_tuner', { on, a4: getState().settings.a4 })
}

export function clearSlot() {
  if (getState().ui.slot) setUi({ slot: null })
}

export function closeSidebar() {
  setUi({ sidebar: false, slot: null, popover: null })
}

export function showPresets() {
  setUi({ sidebar: true, sideTab: 'presets', slot: null, popover: null })
}

export function openSlot(slot: Slot | null) {
  showBoard()
  const ui = getState().ui
  const returnTo = ui.slot?.returnTo ?? (ui.sidebar ? ui.sideTab : 'closed')
  setUi({
    slot: slot ? { ...slot, returnTo } : null, sidebar: true, sideTab: 'gear', popover: null,
    ...(slot ? { browseSub: null, search: '', chips: [], brandFilter: [], browseInstrument: 'auto' } : {}),
  })
}

// A position picked on the board is temporary. A player who already had
// the gear list open should be able to keep adding pedals there.
export function finishSlot() {
  const { slot } = getState().ui
  if (!slot) return
  if (slot.returnTo === 'gear') return clearSlot()
  setUi({ slot: null, sidebar: slot.returnTo !== 'closed', sideTab: 'presets', browseSub: null, search: '' })
}

export function focusSearch(tab = getState().ui.sideTab) {
  const focus = (selector: string) => {
    const input = document.querySelector<HTMLInputElement>(selector)
    if (input) return input.select()
    requestAnimationFrame(() => {
      // A double click can already have opened the inline name editor.
      if (!document.querySelector('.preset-rename')) document.querySelector<HTMLInputElement>(selector)?.select()
    })
  }
  const sheet = getState().ui.sheet
  if (sheet && !isPage(sheet)) return
  if (tab === 'presets') showPresets()
  else if (!getState().ui.sidebar || getState().ui.sideTab !== tab) openSlot(null)
  focus(tab === 'gear' ? '#gear-search' : '#preset-search')
}

export function placeGear(gear: string, slot: Slot) {
  const p = currentPreset(getState())
  const kind = kindOf(gear)
  if (slot.kind === 'insert') {
    if (kind !== 'pedal') return toast('앰프와 캐비닛은 같은 장비 위에 놓아 주세요')
    const b = insertGear(gear, slot.zone, slot.at)
    if (b) announce(captionName(b) + ' 추가')
    return b
  }
  const zone = slotOf(p, slot.id)
  if (!zone) return
  if (kind !== (zone === 'pre' || zone === 'post' ? 'pedal' : zone)) return toast('같은 종류의 장비 위에 놓아 주세요')
  replaceBlock(slot.id, gear)
  select(slot.id)
  const b = findBlock(currentPreset(getState()), slot.id)
  if (b) announce(captionName(b) + ' 선택')
  return b
}

export function setSound(id: string, sound: SoundRef | undefined, ir?: string) {
  const p = currentPreset(getState())
  const b = findBlock(p, id)
  if (!b || (ir !== undefined ? ir === b.ir : JSON.stringify(b.sound) === JSON.stringify(sound))) return
  commit('소리 바꾸기', (q) => mapBlock(q, id, (x) => (ir !== undefined ? { ...x, ir } : { ...x, sound })))
}

export function setZoom(z: 'auto' | number) {
  const s = getState()
  setState({ settings: { ...s.settings, zoom: z } })
  persist('settings')
  applyZoom()
}

const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.5]
export function stepZoom(d: -1 | 1 | 0) {
  const s = getState()
  const cur = s.settings.zoom === 'auto' ? 1 : s.settings.zoom
  if (d === 0) return setZoom('auto')
  const i = ZOOMS.findIndex((z) => Math.abs(z - cur) < 0.01)
  setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 2 : i) + d))])
}

export function applyZoom() {
  const z = getState().settings.zoom
  const f = z === 'auto' ? 1 : z
  void call('set_zoom', { factor: f }).catch(() => undefined)
}

export function setMaster(db: number) {
  const s = getState()
  setState({ settings: { ...s.settings, masterDb: db } })
  persist('settings')
}

export function autoLinkIfEmpty() {
  const p = currentPreset(getState())
  if (p.stomps.every((x) => !x)) commit('발 스위치 연결', (q) => ({ ...q, stomps: autoStomps(q) }), { silent: true })
}

export const modKey = isMac ? '⌘' : 'Ctrl'
