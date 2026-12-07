// ============================================================
// Lama Stylers — Gemini key BYOK, chỉ lưu localStorage
// (THAY src/services/apiKeyService.js)
//
// Bảo mật: key CHỈ lưu localStorage trên máy user, KHÔNG sync lên server.
// Mất máy thì nhập lại. Đây là lựa chọn đúng cho free tier:
// không tốn DB, không lộ key.
// ============================================================
const STORAGE_KEYS = { GEMINI: 'lama_stylers_gemini_api_key' }

export const setGeminiApiKey = (key) => {
  if (key) localStorage.setItem(STORAGE_KEYS.GEMINI, key)
  else localStorage.removeItem(STORAGE_KEYS.GEMINI)
}
export const getGeminiApiKey = () => localStorage.getItem(STORAGE_KEYS.GEMINI) || null
export const clearApiKeys = () => localStorage.removeItem(STORAGE_KEYS.GEMINI)
export const hasValidApiKeys = () => !!getGeminiApiKey()

export function isValidGeminiKeyFormat(key) {
  if (typeof key !== 'string') return false
  const trimmed = key.trim()
  return trimmed.length >= 20 && trimmed.length <= 256 && /^[A-Za-z0-9_.~-]+$/.test(trimmed)
}

// Giữ tên hàm cũ để không phải sửa chỗ gọi, nhưng chỉ lưu local.
export async function saveGeminiKey(key) {
  setGeminiApiKey(key || null)
  return true
}
export async function loadGeminiKey() {
  return getGeminiApiKey()
}
export async function clearGeminiKey() {
  clearApiKeys()
}

export const testApiKeys = async (geminiKey) => {
  const key = typeof geminiKey === 'string' ? geminiKey.trim() : ''
  if (!isValidGeminiKeyFormat(key)) {
    return { valid: false, error: 'Key không hợp lệ: cần ít nhất 20 ký tự, không có khoảng trắng hay ký tự đặc biệt.' }
  }
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(key)}`)
    if (!r.ok) {
      let errorMsg = 'Gemini API Key không hợp lệ'
      try { const e = await r.json(); errorMsg = e.error?.message || errorMsg } catch { /* không đọc được body lỗi */ }
      return { valid: false, error: errorMsg }
    }
    return { valid: true, error: '' }
  } catch (e) {
    return { valid: false, error: 'Không thể kết nối để kiểm tra API Key.' }
  }
}
