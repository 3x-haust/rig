import { call } from '../engine/bridge'
import { applyZoom } from './actions'
import { startAudio } from './audio'
import { persist } from './persist'
import { getState, setState, type Settings } from './store'

/** Store new settings and apply whatever part of them the running app has to react to. */
export function saveSettings(patch: Partial<Settings>) {
  const prev = getState().settings
  const next = { ...prev, ...patch }
  setState({ settings: next })
  persist('settings')
  const device = (a: Settings['audio']) => JSON.stringify({ ...a, inputTrimDb: 0 })
  if (device(prev.audio) !== device(next.audio)) void startAudio()
  if (prev.zoom !== next.zoom) applyZoom()
  if (prev.a4 !== next.a4 && getState().ui.tuner) void call('engine_tuner', { on: true, a4: next.a4 })
}
