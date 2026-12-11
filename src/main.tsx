import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/base.css'
import './styles/app.css'
import './styles/studio.css'
import { isTauri } from './platform'

if (!isTauri) (await import('./engine/mock')).installMock()

const route = location.hash.replace(/^#\/?/, '').split('/')
const root = createRoot(document.getElementById('root')!)

if (route[0] === 'settings' || route[0] === 'credits' || route[0] === 'about') {
  const { bootWindow } = await import('./windows/boot')
  root.render(<StrictMode>{await bootWindow(route[0], route[1])}</StrictMode>)
} else {
  const { boot } = await import('./app/boot')
  const App = await boot()
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
