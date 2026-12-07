import { T3K_KEY, REDIRECT_URI } from './config'
import { T3KClient, handleOAuthCallbackFromPopup, startLoadToneFlowPopup, startSelectFlowPopup, type OAuthCallbackResult } from './tone3000-client'
import type { Model, Tone } from './types'
import type { AssetRef } from '../audio/library'

export const t3kEnabled = Boolean(T3K_KEY)

let authListeners: Array<() => void> = []
export const client = new T3KClient(T3K_KEY, () => authListeners.forEach((f) => f()))
export const onAuthLost = (f: () => void) => {
  authListeners.push(f)
  return () => {
    authListeners = authListeners.filter((x) => x !== f)
  }
}

export function relayPopupCallback() {
  const params = new URLSearchParams(window.location.search)
  const isCallback = params.has('code') || (params.has('error') && params.has('state')) || params.has('canceled')
  if (!isCallback) return false
  const isPopup = Boolean(window.opener) || sessionStorage.getItem('t3k_popup_mode') === '1' || window.name === 't3k_select'
  if (!isPopup) {
    history.replaceState(null, '', '/')
    return false
  }
  const message = {
    type: 't3k_oauth_callback',
    code: params.get('code'),
    state: params.get('state'),
    error: params.get('error'),
    tone_id: params.get('tone_id'),
    canceled: params.get('canceled') === 'true',
  }
  if (window.opener) window.opener.postMessage(message, window.location.origin)
  else {
    const bc = new BroadcastChannel('t3k_oauth')
    bc.postMessage(message)
    bc.close()
  }
  window.close()
  return true
}

export type Pick = 'amp' | 'amp-cab' | 'pedal' | 'cab' | 'space'

function runFlow(open: () => Promise<Window | null>): Promise<OAuthCallbackResult> {
  return new Promise((resolve) => {
    let done = false
    const finish = (r: OAuthCallbackResult) => {
      if (done) return
      done = true
      window.removeEventListener('message', onMessage)
      bc.close()
      clearInterval(timer)
      if (r.ok) client.setTokens(r.tokens)
      resolve(r)
    }
    const onMessage = async (event: MessageEvent) => {
      if (event.data?.type !== 't3k_oauth_callback') return
      const r = await handleOAuthCallbackFromPopup(T3K_KEY, REDIRECT_URI, event)
      if (r) finish(r)
    }
    window.addEventListener('message', onMessage)
    const bc = new BroadcastChannel('t3k_oauth')
    bc.onmessage = onMessage
    let popup: Window | null = null
    const timer = setInterval(() => {
      if (popup && popup.closed) setTimeout(() => finish({ ok: false, error: 'canceled' }), 1500)
    }, 600)
    open().then((w) => {
      popup = w
      if (!w) finish({ ok: false, error: 'popup_blocked' })
    })
  })
}

export function selectTone(pick: Pick): Promise<OAuthCallbackResult> {
  const options =
    pick === 'cab'
      ? { gears: 'cab', format: 'ir' as const, preview: true, menubar: true }
      : pick === 'space'
        ? { gears: 'space', format: 'ir' as const, preview: true, menubar: true }
        : { gears: pick, format: 'nam' as const, preview: true, menubar: true }
  return runFlow(() => startSelectFlowPopup(T3K_KEY, REDIRECT_URI, options as Parameters<typeof startSelectFlowPopup>[2]))
}

export function loadTone(toneId: number): Promise<OAuthCallbackResult> {
  return runFlow(() => startLoadToneFlowPopup(T3K_KEY, REDIRECT_URI, toneId, { menubar: true }))
}

export function flowError(e: string) {
  if (e === 'popup_blocked') return '팝업이 막혔어요. 주소창에서 팝업을 허용해 주세요.'
  if (e === 'canceled') return ''
  return e
}

export async function modelsOf(toneId: number | string): Promise<Model[]> {
  for (const arch of ['2', '1', 'custom'] as const) {
    const r = await client.listModels(toneId, { architecture: arch, pageSize: 100 } as Parameters<typeof client.listModels>[1])
    if (r.data.length) return r.data
  }
  return []
}

export function refFrom(tone: Tone, m: Model): AssetRef {
  const kind = tone.format === 'ir' ? 'ir' : 'nam'
  const group: AssetRef['group'] =
    tone.gear === 'amp'
      ? 'amp'
      : tone.gear === 'amp-cab' || tone.gear === 'full-rig'
        ? 'full-rig'
        : tone.gear === 'pedal'
          ? 'pedal'
          : tone.gear === 'cab'
            ? 'cab'
            : tone.gear === 'space'
              ? 'reverb'
              : kind === 'ir'
                ? 'cab'
                : 'other'
  const maker = tone.makes?.[0]?.name
  return {
    id: `t3k:${m.id}`,
    kind,
    name: tone.title + (m.name && m.name !== tone.title ? ` · ${m.name}` : ''),
    maker,
    source: 'tone3000',
    group,
    url: m.model_url,
    toneId: tone.id,
    modelId: m.id,
    author: tone.user?.username,
    toneUrl: tone.url,
    license: tone.license,
    image: tone.images?.[0],
    addedAt: Date.now(),
  }
}

export const t3kFetch = (url: string) => client.fetchModelFile(url)
