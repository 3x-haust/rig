export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && !(window as { __RIG_MOCK__?: boolean }).__RIG_MOCK__

const forced = new URLSearchParams(location.search).get('os')
const ua = navigator.userAgent

export const OS: 'macos' | 'windows' | 'linux' = forced === 'windows' || forced === 'macos' || forced === 'linux' ? forced : /Windows/.test(ua) ? 'windows' : /Mac/.test(ua) ? 'macos' : 'linux'
export const isMac = OS === 'macos'
export const isWin = OS === 'windows'

export const MOD = isMac ? '⌘' : 'Ctrl+'
export const SHIFT = isMac ? '⇧' : 'Shift+'
export const ALT = isMac ? '⌥' : 'Alt+'

document.documentElement.dataset.os = OS
if (isTauri) document.documentElement.dataset.app = ''
