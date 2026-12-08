import { T3K_KEY } from '../t3k/config'
import { T3KClient, handleCallbackUrl, selectFlowUrl } from '../t3k/tone3000-client'
import { call, onDeepLink } from '../engine/bridge'
import { prefetchT3k } from '../engine/resolve'
import { gearInfo } from '../gear/model'
import { findBlock } from '../model/types'
import { currentPreset, getState, setUi, type T3kPick } from './store'
import { setSound, toast } from './actions'
import { isTauri } from '../platform'

export const t3kEnabled = Boolean(T3K_KEY)
export const client = new T3KClient(T3K_KEY, () => toast('TONE3000 로그인이 풀렸어요'))

let redirect = ''
let pending: { blockId: string } | null = null

export async function pickFromT3k(blockId: string) {
  if (!t3kEnabled) {
    toast('TONE3000 키가 아직 없어요')
    return
  }
  if (getState().ui.offline) {
    toast('오프라인이에요')
    return
  }
  if (!client.isConnected()) {
    const raw = await call('store_load', { name: 't3k' }).catch(() => null)
    const saved = raw ? (JSON.parse(raw) as { tokens?: Parameters<typeof client.setTokens>[0] } | null) : null
    if (saved?.tokens) client.setTokens(saved.tokens)
  }
  const b = findBlock(currentPreset(getState()), blockId)
  const kind = b ? gearInfo(b.gear)?.kind : 'pedal'
  const { redirectUri } = await call('t3k_listen')
  redirect = redirectUri
  pending = { blockId }
  const options = kind === 'cab' ? { gears: 'cab', format: 'ir' as const, preview: true } : { gears: kind === 'amp' ? 'amp_amp-cab' : 'pedal', format: 'nam' as const, preview: true }
  const url = await selectFlowUrl(T3K_KEY, redirectUri, options as Parameters<typeof selectFlowUrl>[2])
  lastUrl = url
  await openExternal(url)
  setUi({ sheet: { kind: 't3kWait', blockId } })
}

let lastUrl = ''
export const reopenBrowser = () => lastUrl && openExternal(lastUrl)

export async function openExternal(url: string) {
  if (!isTauri) {
    window.open(url, '_blank')
    return
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  await openUrl(url)
}

export function cancelT3k() {
  pending = null
  void call('t3k_cancel').catch(() => undefined)
  setUi({ sheet: null })
}

async function onCallback(url: string) {
  if (!pending || !url.includes('code=') && !url.includes('error=') && !url.includes('canceled=')) return
  const r = await handleCallbackUrl(T3K_KEY, redirect, url)
  if (!r.ok) {
    setUi({ sheet: null })
    if (r.error !== 'canceled') toast(`TONE3000: ${r.error}`)
    return
  }
  client.setTokens(r.tokens)
  void call('store_save', { name: 't3k', json: JSON.stringify({ tokens: r.tokens }) }).catch(() => undefined)
  if (!r.toneId) {
    setUi({ sheet: null })
    return
  }
  const tone = await client.getTone(r.toneId)
  const models = (await client.listModels(r.toneId, { pageSize: 50 } as never)).data
  const m = models.find((x) => x.size === 'standard') ?? models[0]
  if (!m) {
    toast('이 톤에는 받을 파일이 없어요')
    setUi({ sheet: null })
    return
  }
  const pick: T3kPick = {
    toneId: tone.id,
    modelId: m.id,
    title: tone.title,
    author: tone.user?.username,
    authorUrl: tone.user?.url,
    url: tone.url,
    license: tone.license,
    format: tone.format === 'ir' ? 'IR' : 'NAM',
    gear: tone.gear,
    image: tone.images?.[0],
    modelUrl: m.model_url,
  }
  setUi({ sheet: { kind: 't3kConfirm', blockId: pending.blockId, tone: pick } })
}

export async function applyT3k(blockId: string, t: T3kPick) {
  setUi({ sheet: null })
  pending = null
  const token = await client.accessToken()
  const ext = t.format === 'IR' ? 'wav' : 'nam'
  prefetchT3k(t.modelId, t.modelUrl, ext, token)
  if (t.format === 'IR') {
    toast('IR을 받는 중이에요')
    return
  }
  setSound(blockId, { type: 't3k', toneId: t.toneId, modelId: t.modelId, title: t.title, author: t.author, authorUrl: t.authorUrl, url: t.url, license: t.license, format: t.format, modelUrl: t.modelUrl })
}

export function installT3k() {
  void onDeepLink((url) => void onCallback(url))
}
