import { call, onMenu, onOpenFiles, onSettingsChanged } from '../engine/bridge'
import { startFrames } from '../engine/frames'
import { startSync } from '../engine/sync'
import { setLegacyParams } from '../engine/resolve'
import { LEGACY_OF } from '../engine/pedalSpec'
import { ensureGear } from '../gear/catalog'
import { factoryPresets } from '../model/factory'
import { chainOf } from '../model/types'
import { isMac, isTauri } from '../platform'
import { installAudioEvents, startAudio } from './audio'
import { applyZoom, autoLinkIfEmpty } from './actions'
import { watchUpdates } from './update'
import { installKeys } from './keys'
import { nativeMenu, runAction } from './menu'
import { flushAll, loadAll, mergeSettings, persist } from './persist'
import { getState, isEdited, listen, presetLabel, setState, setUi } from './store'
import { installT3k } from './t3k'
import { onHistory } from './edit'
import App from '../ui/App'

function watchMenu() {
  if (!isMac || !isTauri) return
  let lastJson = ''
  let queued = false
  const push = () => {
    queued = false
    const menu = nativeMenu(getState())
    const json = JSON.stringify(menu)
    if (json === lastJson) return
    lastJson = json
    void call('menu_set', { menu }).catch(() => undefined)
  }
  const kick = () => {
    if (queued) return
    queued = true
    setTimeout(push, 50)
  }
  listen(kick)
  document.addEventListener('focusin', kick)
  document.addEventListener('focusout', kick)
  onHistory(kick)
  push()
}

function watchTitle() {
  let last = ''
  const push = () => {
    const s = getState()
    const title = presetLabel(s, s.cur)
    const edited = isEdited(s, s.cur)
    const key = `${title}|${edited}`
    if (key === last) return
    last = key
    document.title = `RIG — ${title}${edited ? ' ●' : ''}`
    if (isTauri) void call('window_set_title', { title, edited }).catch(() => undefined)
  }
  listen(push)
  push()
}

function watchPersist() {
  let prev = getState()
  listen(() => {
    const s = getState()
    if (s.edits !== prev.edits) persist('edits')
    if (s.user !== prev.user) persist('presets')
    if (s.settings !== prev.settings) persist('settings')
    if (s.favorites !== prev.favorites || s.favPresets !== prev.favPresets) persist('favorites')
    if (s.recents !== prev.recents) persist('recents')
    if (s.cur !== prev.cur || s.sel !== prev.sel || s.instrument !== prev.instrument || s.footMode !== prev.footMode || s.metronome !== prev.metronome || s.ui.sidebar !== prev.ui.sidebar || s.ui.sideTab !== prev.ui.sideTab || s.ui.sideWidth !== prev.ui.sideWidth || s.ui.browseSub !== prev.ui.browseSub || s.ui.presetFilter !== prev.ui.presetFilter) persist('session')
    prev = s
  })
  window.addEventListener('beforeunload', flushAll)
  window.addEventListener('pagehide', flushAll)
}

async function installDrops() {
  if (!isTauri) return
  const { getCurrentWebview } = await import('@tauri-apps/api/webview')
  const { dropFiles } = await import('./files')
  const { boardGap } = await import('../ui/drag')
  await getCurrentWebview().onDragDropEvent((e) => {
    const p = e.payload
    if (p.type === 'over' || p.type === 'enter') {
      const pos = 'position' in p ? p.position : null
      window.dispatchEvent(new CustomEvent('rig:file-over', { detail: pos ? { x: pos.x / devicePixelRatio, y: pos.y / devicePixelRatio } : null }))
    } else if (p.type === 'leave') window.dispatchEvent(new CustomEvent('rig:file-over', { detail: null }))
    else if (p.type === 'drop') {
      const x = p.position.x / devicePixelRatio
      const y = p.position.y / devicePixelRatio
      window.dispatchEvent(new CustomEvent('rig:file-over', { detail: null }))
      const hit = document.elementFromPoint(x, y)
      const el = hit?.closest<HTMLElement>('[data-drop]') ?? hit?.closest('.tool-page')?.querySelector<HTMLElement>('[data-drop^="audio:"]')
      const d = el?.dataset.drop
      if (d?.startsWith('audio:')) {
        window.dispatchEvent(new CustomEvent('rig:audio-drop', { detail: { id: d.slice(6), paths: p.paths } }))
        return
      }
      const target = d?.startsWith('block:') ? { kind: 'block' as const, id: d.slice(6) } : d?.startsWith('gap:') ? { kind: 'gap' as const, zone: d.split(':')[1] as 'pre' | 'post', at: Number(d.split(':')[2]) } : null
      const room = hit?.closest<HTMLElement>('.board-room')
      void dropFiles(p.paths, target ?? (room ? boardGap(room, x, y) : null))
    }
  })
  void onOpenFiles((paths) => void dropFiles(paths, null))
}

export async function boot() {
  const factory = await factoryPresets()
  await loadAll(factory)
  const s = getState()
  await ensureGear([...s.user, ...Object.values(s.edits)].flatMap((p) => (p ? chainOf(p).map((b) => b.gear) : []))).catch(() => undefined)
  setState({ ready: true })
  if (!s.settings.firstRunDone) setUi({ sheet: { kind: 'firstRun', step: 0 } })
  autoLinkIfEmpty()
  applyZoom()
  startFrames()
  await call('engine_legacy_params', { ids: [...new Set(Object.values(LEGACY_OF))] })
    .then(setLegacyParams)
    .catch(() => undefined)
  startSync()
  installAudioEvents()
  installKeys()
  installT3k()
  watchPersist()
  watchTitle()
  watchMenu()
  void installDrops()
  void onMenu((id) => runAction(id, 'menu'))
  void onSettingsChanged((json) => {
    const next = mergeSettings(JSON.parse(json))
    const prev = getState().settings
    setState({ settings: next })
    const dev = (a: typeof next.audio) => JSON.stringify({ ...a, inputTrimDb: 0 })
    if (dev(prev.audio) !== dev(next.audio)) void startAudio()
    if (prev.zoom !== next.zoom) applyZoom()
    if (prev.a4 !== next.a4 && getState().ui.tuner) void call('engine_tuner', { on: true, a4: next.a4 })
  })
  window.addEventListener('online', () => setUi({ offline: false }))
  window.addEventListener('offline', () => setUi({ offline: true }))
  if (isTauri) watchUpdates()
  void startAudio()
  void call('app_ready').catch(() => undefined)
  return App
}
