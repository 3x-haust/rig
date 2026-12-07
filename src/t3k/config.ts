export const T3K_API = ((import.meta.env.VITE_T3K_API_DOMAIN as string | undefined) ?? 'https://www.tone3000.com').replace(/\/+$/, '')
export const T3K_KEY = (import.meta.env.VITE_T3K_KEY as string | undefined) ?? ''
export const REDIRECT_URI = `${window.location.origin}/`
