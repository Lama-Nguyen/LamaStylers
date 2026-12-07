import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import 'animate.css/animate.min.css'
import 'hover.css/css/hover-min.css'
import './styles/index.css'
import { applyTheme, getStoredTheme } from './hooks/useTheme.jsx'

// Đổi màu giao diện (v3.1.45): áp theme đã lưu TRƯỚC khi render để không chớp
// màu — mặc định bản sáng trắng + xanh dương, bản gốc là tối tím/vàng.
applyTheme(getStoredTheme())

// Lỗi frontend ghi bằng console.error (xem ErrorBoundary).

// Đăng ký service worker (chỉ production) — cho phép cài PWA & hiện khung app khi offline
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) =>
      console.warn('Đăng ký service worker thất bại:', e)
    )
  })
}

window.addEventListener('unhandledrejection', (event) => {
  console.error(event.reason instanceof Error ? event.reason : new Error(String(event.reason)))
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
