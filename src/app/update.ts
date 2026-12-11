import { listen } from '@tauri-apps/api/event'
import { call } from '../engine/bridge'
import { toast } from './actions'
import { finishSaving } from './persist'
import { setUi } from './store'

let checking: Promise<string | null> | null = null
let installing = false

export async function checkUpdate(manual = false) {
  if (manual) toast('업데이트를 확인하고 있어요…')
  try {
    checking ??= call('update_check').finally(() => { checking = null })
    const version = await checking
    setUi({ updateReady: version })
    if (manual && !version) toast('지금 버전이 최신이에요')
  } catch (e) { if (manual) toast(String(e)) }
}

export async function installUpdate(version: string) {
  if (installing) return
  installing = true
  try {
    await finishSaving()
    await call('update_install', { version })
  } catch (e) { toast(String(e)) }
  finally { installing = false }
}

export function watchUpdates() {
  void listen<string>('app://update-ready', e => setUi({ updateReady: e.payload }))
  void checkUpdate()
  window.setInterval(() => { if (navigator.onLine) void checkUpdate() }, 15 * 60_000)
  window.addEventListener('online', () => void checkUpdate())
}
