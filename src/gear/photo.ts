import { useSyncExternalStore } from 'react'
import { photoUrls } from './catalog'
import { isTauri, isWin } from '../platform'

const failed = new Map<string, number>()
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}

const relOf = (id: string) => (id.startsWith('amp:') ? `amps/${id.slice(4)}.png` : id.startsWith('cab:') ? `cabs/${id.slice(4)}.png` : `pedals/${id}.png`)

export function photoSources(id: string): string[] {
  const urls = photoUrls(id)
  if (!isTauri) return urls
  const q = urls.map((u) => `u=${encodeURIComponent(u)}`).join('&')
  const base = isWin ? 'http://rigcache.localhost' : 'rigcache://localhost'
  return [`${base}/${relOf(id)}?${q}`]
}

export function usePhoto(id: string) {
  const urls = photoSources(id)
  const i = useSyncExternalStore(subscribe, () => failed.get(id) ?? 0)
  const dead = i >= urls.length
  return {
    src: urls[Math.min(i, urls.length - 1)],
    dead,
    onError: () => {
      failed.set(id, (failed.get(id) ?? 0) + 1)
      listeners.forEach((f) => f())
    },
  }
}

export function retryPhotos() {
  failed.clear()
  listeners.forEach((f) => f())
}

const warmed = new Set<string>()

/** Start the download before the board asks, so a preset opens with its photos in place. */
export function preloadPhotos(ids: string[]) {
  for (const id of ids) {
    if (warmed.has(id)) continue
    warmed.add(id)
    const src = photoSources(id)[0]
    if (src) new Image().src = src
  }
}
