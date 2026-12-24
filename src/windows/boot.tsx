import { call } from '../engine/bridge'
import { mergeSettings } from '../app/persist'
import { setState } from '../app/store'
import { Credits } from './Credits'
import { About } from './About'

export async function bootWindow(kind: string) {
  const raw = await call('store_load', { name: 'settings' }).catch(() => null)
  setState({ settings: mergeSettings(raw ? JSON.parse(raw) : null), ready: true })
  document.body.classList.add('aux')
  return kind === 'credits' ? <Credits /> : <About />
}
