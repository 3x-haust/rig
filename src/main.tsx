import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './unit/unit.css'
import App from './App'
import { relayPopupCallback } from './t3k/t3k'

if (!relayPopupCallback()) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
