/** Keep accepted video links in sync with reference::youtube_id. Never open the pasted URL directly. */
export function youtubeVideo(link: string) {
  try {
    const url = new URL(link.trim())
    if (url.protocol !== 'https:') return null
    const path = url.pathname.replace(/\/+$/, '')
    const id = url.hostname === 'youtu.be' ? path.slice(1)
      : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)
        ? path === '/watch' ? url.searchParams.get('v') : /^\/(?:live|shorts|embed)\/([^/]+)$/.exec(path)?.[1]
        : null
    if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return null
    const t = url.searchParams.get('t') ?? url.searchParams.get('start') ?? new URLSearchParams(url.hash.slice(1)).get('t') ?? ''
    const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t)
    const seconds = /^\d+$/.test(t) ? Number(t) : hms
      ? Number(hms[1] || 0) * 3600 + Number(hms[2] || 0) * 60 + Number(hms[3] || 0) : 0
    return { id, start: Math.min(86400, seconds) }
  } catch {
    return null
  }
}
