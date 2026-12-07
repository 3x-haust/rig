import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './unit/unit.css'
import App from './App'
import { relayPopupCallback } from './t3k/t3k'
import { ensureGear } from './audio/catalog'

const savedGear = () => {
  try {
    return [...(localStorage.getItem('rig.v1') ?? '').matchAll(/"model":"p:([^"]+)"/g)].map((m) => m[1])
  } catch {
    return []
  }
}

if (!relayPopupCallback()) {
  await ensureGear(savedGear()).catch(() => undefined)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
