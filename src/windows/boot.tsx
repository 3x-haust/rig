import { call, onSettingsChanged } from '../engine/bridge'
import { startFrames } from '../engine/frames'
import { mergeSettings } from '../app/persist'
import { getState, setState } from '../app/store'
import { Settings } from './Settings'
import { Credits } from './Credits'
import { About } from './About'

export async function bootWindow(kind: string, tab?: string) {
  const raw = await call('store_load', { name: 'settings' }).catch(() => null)
  setState({ settings: mergeSettings(raw ? JSON.parse(raw) : null), ready: true })
  void onSettingsChanged((json) => setState({ settings: mergeSettings(JSON.parse(json)) }))
  document.body.classList.add('aux')
  if (kind === 'settings') {
    startFrames()
    const st = await call('engine_status').catch(() => null)
    setState((s) => ({ engine: { ...s.engine, status: st } }))
    return <Settings initial={tab || getState().settings.settingsTab} />
  }
  if (kind === 'credits') return <Credits />
  return <About />
}
