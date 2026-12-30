import React from 'react'
import ReactDOM from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import App from './App'
import './index.css'

// Keep browser previews on one stable origin. Vercel gives each deployment
// URL separate localStorage, which otherwise creates a new device identity
// when the same phone opens a different preview URL.
const CANONICAL_PREVIEW_HOST = 'ntrack-git-ontells-implementation-phase-1-matech2.vercel.app'
const currentHost = window.location.hostname.toLowerCase()
const isUniqueVercelPreview = /^ntrack-[a-z0-9]{6,}-matech2\.vercel\.app$/i.test(currentHost)

if (isUniqueVercelPreview && currentHost !== CANONICAL_PREVIEW_HOST) {
  window.location.replace(
    `https://${CANONICAL_PREVIEW_HOST}${window.location.pathname}${window.location.search}${window.location.hash}`,
  )
} else {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

// The PWA service worker is for browser installs. Capacitor packages the
// built web assets inside its native WebView and does not need this worker.
if (
  import.meta.env.PROD &&
  !Capacitor.isNativePlatform() &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => {
        // The app remains usable if service-worker registration is unavailable.
      })
  })
}
