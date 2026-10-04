import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './styles/index.css'
import { initFrontendSentry, captureException } from './lib/sentry.js'

initFrontendSentry()

// Đăng ký service worker (chỉ production) — cho phép cài PWA & hiện khung app khi offline
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) =>
      console.warn('Đăng ký service worker thất bại:', e)
    )
  })
}

window.addEventListener('unhandledrejection', (event) => {
  captureException(event.reason instanceof Error ? event.reason : new Error(String(event.reason)))
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
