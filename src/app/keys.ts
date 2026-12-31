import { isMac } from '../platform'
import { youtubeVideo } from './youtube'
import { runAction } from './menu'
import * as A from './actions'
import { mainId } from '../model/types'
import { typeNote } from './keyboard'
import { currentPreset, getState, selection, setUi } from './store'

const textTarget = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  if (!el) return false
  if (el instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button'].includes(el.type)
  return el instanceof HTMLTextAreaElement || el.isContentEditable
}

// The two search fields are where focus lands on opening the library.
// Accept a video link there, but always leave text edits and renaming alone.
const librarySearch = (t: EventTarget | null) =>
  t instanceof HTMLInputElement && (t.id === 'gear-search' || t.id === 'preset-search')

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
  if (s.ui.slot) return A.finishSlot()
  if (s.ui.sidebar && s.ui.sideTab === 'gear') return A.showPresets()
  if (s.ui.presetSearch) return setUi({ presetSearch: '' })
  if (s.ui.tuner) return A.setTuner(false)
  if (selection(s).length > 1) return A.select(selection(s)[0])
  if (s.ui.learning) return setUi({ learning: null })
  A.select(mainId(currentPreset(s)))
  if ((document.activeElement as HTMLElement)?.closest('#stage-list')) (document.activeElement as HTMLElement).blur()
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

  if (!inText && typeNote(e)) return e.preventDefault()
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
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

  if (getState().ui.sheet && !mod) return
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
  const popup = getState().ui.popover
  if (popup && (popup !== 'metronome' || (code !== 'KeyM' && code !== 'Space'))) return
  if (e.shiftKey && /^Digit[1-6]$/.test(code)) return act(`rig.scene.${code.slice(5)}`)
  if (e.shiftKey) return
  if (/^(Digit|Numpad)[1-6]$/.test(code)) {
    e.preventDefault()
    if (e.repeat) return
    const s = getState()
    const index = Number(code.at(-1)) - 1
    if (!s.ui.floor) return A.quickPreset(index)
    const release = A.pressFoot(index)
    if (release) {
      const up = (event: KeyboardEvent | Event) => {
        if (event instanceof KeyboardEvent && event.code !== code) return
        window.removeEventListener('keyup', up)
        window.removeEventListener('blur', up)
        release()
      }
      window.addEventListener('keyup', up)
      window.addEventListener('blur', up)
    }
    return
  }
  const target = e.target as HTMLElement
  const inChain = target.closest?.('#stage-list')
  const inList = target.closest?.('[role="listbox"], [role="menu"], [role="radiogroup"], [role="grid"]')
  switch (k) {
    case 'ArrowUp':
    case 'ArrowDown':
      // A pointer pick leaves no grid cell focused. Keep the two vertical
      // directions available without taking keys from sliders or inputs.
      if (target !== document.body) return
      return act(k === 'ArrowUp' ? 'rig.prevPreset' : 'rig.nextPreset')
    case 'PageUp':
    case 'PageDown':
      if (knob || inList) return
      return act(k === 'PageUp' ? 'rig.prevPreset' : 'rig.nextPreset')
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'Home':
    case 'End':
      if (knob || inList) return
      if (!inChain) {
        if (k === 'ArrowLeft' || k === 'ArrowRight') return act(k === 'ArrowLeft' ? 'rig.prevPreset' : 'rig.nextPreset')
        return
      }
      e.preventDefault()
      A.stepBlock(k === 'Home' ? 'first' : k === 'End' ? 'last' : k === 'ArrowLeft' ? -1 : 1)
      requestAnimationFrame(() => inChain.querySelector<HTMLElement>('.signal-block.primary .signal-select')?.focus({ preventScroll: true }))
      return
    case 'Delete':
    case 'Backspace':
      if (inList || e.repeat) return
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
      if (e.repeat) return
      return act('view.metronome')
    case 'KeyF':
      if (!e.repeat) setUi({ floor: !getState().ui.floor, linking: null })
      return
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
    if (getState().ui.sheet || textTarget(document.activeElement) || window.getSelection()?.toString()) return
    A.copyBlocks(e)
  })
  document.addEventListener('cut', (e) => {
    if (getState().ui.sheet || textTarget(document.activeElement) || window.getSelection()?.toString()) return
    A.copyBlocks(e, true)
  })
  document.addEventListener('paste', (e) => {
    if (getState().ui.sheet || (textTarget(document.activeElement) && !librarySearch(document.activeElement))) return
    const link = e.clipboardData?.getData('text/plain').trim()
    if (link && youtubeVideo(link)) {
      e.preventDefault()
      e.stopPropagation()
      setUi({ sheet: { kind: 'referenceTone', link }, popover: null })
      return
    }
    if (!textTarget(document.activeElement)) A.pasteBlocks(e)
  })
  document.addEventListener('dragover', e => {
    if (getState().ui.sheet || (textTarget(e.target) && !librarySearch(e.target))) return
    if (e.dataTransfer?.types.some(t => t === 'text/plain' || t === 'text/uri-list')) e.preventDefault()
  })
  document.addEventListener('drop', e => {
    if (getState().ui.sheet || (textTarget(e.target) && !librarySearch(e.target)) || !e.dataTransfer) return
    const link = e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(line => line && !line.startsWith('#'))
      ?? e.dataTransfer.getData('text/plain')
    if (!link || (librarySearch(e.target) && !youtubeVideo(link))) return
    e.preventDefault()
    if (youtubeVideo(link)) setUi({ sheet: { kind: 'referenceTone', link: link.trim() }, popover: null })
  })
  document.addEventListener('contextmenu', (e) => {
    if (!textTarget(e.target)) e.preventDefault()
  })
  window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false })
}
