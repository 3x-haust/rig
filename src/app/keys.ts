import { isMac } from '../platform'
import { runAction } from './menu'
import * as A from './actions'
import { currentPreset, editingRack, getState, setUi } from './store'

const textTarget = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  if (!el) return false
  if (el instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button'].includes(el.type)
  return el instanceof HTMLTextAreaElement || el.isContentEditable
}

const onKnob = (t: EventTarget | null) => Boolean((t as HTMLElement | null)?.closest?.('[role="slider"]'))

let tDown: number | null = null
let tuneTimer = 0

const REGIONS = ['#region-top', '#region-side', '#region-stage', '#region-editor', '#region-floor']

function cycleRegion(back: boolean) {
  const els = REGIONS.map((q) => document.querySelector<HTMLElement>(q)).filter((x): x is HTMLElement => Boolean(x && x.offsetParent))
  const i = els.findIndex((el) => el.contains(document.activeElement))
  const next = els[(i + (back ? -1 : 1) + els.length) % els.length]
  const target = next?.querySelector<HTMLElement>('[data-focus-first], [aria-selected="true"], button, [tabindex="0"], input') ?? next
  target?.focus()
}

export function escape() {
  const s = getState()
  if (s.ui.popover) return setUi({ popover: null })
  if (s.ui.sheet && s.ui.sheet.kind !== 'firstRun') return setUi({ sheet: null })
  if (s.ui.linking !== null) return setUi({ linking: null })
  if (s.ui.audition) return A.cancelAudition()
  if (s.ui.sidebar) return A.closeSidebar()
  if (s.ui.tuner) return A.setTuner(false)
  if (s.ui.rackOpen) return setUi({ rackOpen: false })
  if (s.ui.playPedal) return setUi({ playPedal: null })
  const ed = document.getElementById('region-editor')
  if (ed?.contains(document.activeElement)) document.querySelector<HTMLElement>('#region-stage [aria-selected="true"]')?.focus()
}

export function onKeyDown(e: KeyboardEvent) {
  const mod = isMac ? e.metaKey : e.ctrlKey
  const k = e.key
  const code = e.code
  const inText = textTarget(e.target)
  const act = (id: string) => {
    e.preventDefault()
    runAction(id, 'key')
  }

  if (e.defaultPrevented) return
  if (code === 'Space' && (e.target as HTMLElement)?.closest?.('button:focus-visible')) return
  if (k === 'F6') {
    e.preventDefault()
    return cycleRegion(e.shiftKey)
  }
  if (k === 'Escape') {
    if (inText && (e.target as HTMLInputElement).value && (e.target as HTMLElement).id !== 'gear-search') return
    e.preventDefault()
    return escape()
  }

  if (mod) {
    if (isMac && e.ctrlKey && code === 'KeyS') return act('view.sidebar')
    if (isMac && e.ctrlKey && code === 'KeyF') return act('view.fullscreen')
    if (e.altKey) return
    switch (code) {
      case 'Comma':
        return act('app.settings')
      case 'KeyN':
        return act('file.new')
      case 'KeyS':
        return act(e.shiftKey ? 'file.saveAs' : 'file.save')
      case 'KeyO':
        return act(e.shiftKey ? 'file.loadGear' : 'file.import')
      case 'KeyE':
        return act('file.export')
      case 'KeyZ':
        if (inText) return
        return act(e.shiftKey ? 'edit.redo' : 'edit.undo')
      case 'KeyY':
        if (inText || isMac) return
        return act('edit.redo')
      case 'KeyV':
        if (e.shiftKey && !inText) return act('edit.pasteSettings')
        return
      case 'KeyD':
        return act('edit.duplicate')
      case 'KeyA':
        if (inText) return
        return act('edit.selectAll')
      case 'KeyF':
        return act('edit.find')
      case 'KeyB':
        if (!isMac) return act('view.sidebar')
        return
      case 'Digit1':
        return act('view.presets')
      case 'Digit2':
        return act('view.gear')
      case 'ArrowUp':
        return act('rig.prevPreset')
      case 'ArrowDown':
        return act('rig.nextPreset')
      case 'KeyT':
        return act('view.tuner')
      case 'Equal':
      case 'NumpadAdd':
        return act('view.zoomIn')
      case 'Minus':
      case 'NumpadSubtract':
        return act('view.zoomOut')
      case 'Digit0':
        return act('view.zoomReset')
      case 'Slash':
        return act('help.shortcuts')
      case 'KeyW':
        if (isMac) return act('app.quit')
        return
      case 'KeyQ':
        return
      case 'KeyR':
      case 'KeyP':
      case 'KeyG':
      case 'KeyU':
      case 'KeyJ':
        return e.preventDefault()
    }
    return
  }

  if (k === 'F11' && !isMac) return act('view.fullscreen')
  if (k === 'F5' || k === 'F7' || (k === 'F12' && !import.meta.env.DEV)) return e.preventDefault()
  if (inText || e.altKey || e.target instanceof HTMLSelectElement) return
  if (getState().ui.sheet) return

  const knob = onKnob(e.target)
  if (e.shiftKey && /^Digit[1-6]$/.test(code)) return act(`rig.scene.${code.slice(5)}`)
  if (e.shiftKey) return
  if (/^Digit[1-6]$/.test(code)) {
    e.preventDefault()
    const s = getState()
    const index = Number(code.slice(5)) - 1
    if (!editingRack(s) && currentPreset(s).scenes.some(Boolean)) return A.loadScene(index)
    return A.pressFoot(index)
  }
  if (!editingRack(getState())) {
    if (['Backspace', 'Delete', 'Home', 'End'].includes(k) || code === 'KeyB') return
    if (!knob && !getState().ui.popover && !(e.target as HTMLElement)?.closest?.('[role="listbox"], [role="menu"]')) {
      if (k === 'ArrowLeft') return act('rig.prevPreset')
      if (k === 'ArrowRight') return act('rig.nextPreset')
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') return
  }
  switch (k) {
    case 'PageUp':
      if (knob) return
      return act('rig.prevPreset')
    case 'PageDown':
      if (knob) return
      return act('rig.nextPreset')
    case 'ArrowLeft':
      if (knob || (e.target as HTMLElement).closest?.('[role="listbox"]:not(#stage-list), [role="menu"], [role="radiogroup"]')) return
      return act('rig.prevBlock')
    case 'ArrowRight':
      if (knob || (e.target as HTMLElement).closest?.('[role="listbox"]:not(#stage-list), [role="menu"], [role="radiogroup"]')) return
      return act('rig.nextBlock')
    case 'Home':
      if (knob) return
      e.preventDefault()
      return A.stepBlock('first')
    case 'End':
      if (knob) return
      e.preventDefault()
      return A.stepBlock('last')
    case 'Delete':
    case 'Backspace':
      return act('edit.delete')
  }
  switch (code) {
    case 'KeyB':
      return act('rig.toggle')
    case 'KeyI':
      return act('rig.insert')
    case 'KeyR':
      return act('rig.replace')
    case 'KeyM':
      return act('view.metronome')
    case 'KeyF':
      return setUi({ rackOpen: true, floor: !editingRack(getState()) || !getState().ui.floor })
    case 'BracketLeft':
    case 'BracketRight':
      e.preventDefault()
      window.dispatchEvent(new CustomEvent('rig:page', { detail: code === 'BracketLeft' ? -1 : 1 }))
      return
    case 'Space':
      e.preventDefault()
      if (e.repeat) return
      return A.setMetronome({ on: !getState().metronome.on })
    case 'KeyT':
      e.preventDefault()
      if (e.repeat || tDown !== null) return
      if (getState().ui.tuner) {
        A.setTuner(false)
        tDown = -1
        return
      }
      tDown = performance.now()
      tuneTimer = window.setTimeout(() => {
        A.setTuner(true)
        tDown = -1
      }, 600)
      return
  }
}

export function onKeyUp(e: KeyboardEvent) {
  if (e.code === 'KeyT' && tDown !== null) {
    clearTimeout(tuneTimer)
    if (tDown >= 0) A.tapTempo()
    tDown = null
  }
}

export function installKeys() {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  document.addEventListener('copy', (e) => {
    if (!editingRack(getState()) || textTarget(document.activeElement) || window.getSelection()?.toString()) return
    A.copyBlocks(e)
  })
  document.addEventListener('cut', (e) => {
    if (!editingRack(getState()) || textTarget(document.activeElement) || window.getSelection()?.toString()) return
    A.copyBlocks(e, true)
  })
  document.addEventListener('paste', (e) => {
    if (!editingRack(getState()) || textTarget(document.activeElement)) return
    A.pasteBlocks(e)
  })
  document.addEventListener('contextmenu', (e) => {
    if (!textTarget(e.target)) e.preventDefault()
  })
  window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false })
}
