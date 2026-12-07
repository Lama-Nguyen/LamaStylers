import { useCallback, useEffect, useState } from 'react'

// Đổi màu giao diện Lama Stylers (v3.1.45) — theo quyết định Tyler đã duyệt
// cho toàn bộ web (trừ LamaGym):
// - Mặc định: bản sáng trắng + xanh dương #2563EB (data-theme="light").
// - Bấm đổi: bản màu gốc đã thiết kế — nền tối tím + vàng (data-theme="original").
// - Lựa chọn lưu ở localStorage, nhớ lại cho lần mở sau.
export const THEME_STORAGE_KEY = 'lama_theme'
export const THEME_EVENT = 'lama-theme-change'

export function getStoredTheme() {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'original' ? 'original' : 'light'
  } catch {
    return 'light'
  }
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === 'original' ? 'original' : 'light'
}

export function useTheme() {
  const [theme, setThemeState] = useState(() => getStoredTheme())

  const setTheme = useCallback((next) => {
    const t = next === 'original' ? 'original' : 'light'
    try { localStorage.setItem(THEME_STORAGE_KEY, t) } catch { /* private mode */ }
    applyTheme(t)
    setThemeState(t)
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: t }))
  }, [])

  // Đồng bộ khi có nút đổi màu khác (trang Home / trang Cài đặt) bấm đổi.
  useEffect(() => {
    const onChange = (e) => setThemeState(e.detail === 'original' ? 'original' : 'light')
    window.addEventListener(THEME_EVENT, onChange)
    return () => window.removeEventListener(THEME_EVENT, onChange)
  }, [])

  useEffect(() => { applyTheme(theme) }, [theme])

  return {
    theme,
    setTheme,
    isLight: theme === 'light',
    toggleTheme: () => setTheme(theme === 'light' ? 'original' : 'light'),
  }
}
