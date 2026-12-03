import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Capture Android/Chrome PWA install prompt early so any view (e.g. FarmerPortal) can trigger it
window.__deferredPwaPrompt = null
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  window.__deferredPwaPrompt = e
  window.dispatchEvent(new CustomEvent('farmalert:pwa-installable'))
})

window.addEventListener('appinstalled', () => {
  window.__deferredPwaPrompt = null
  window.dispatchEvent(new CustomEvent('farmalert:pwa-installed'))
})

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
