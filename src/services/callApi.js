// ============================================================
// Lama Stylers — callApi bằng Supabase token (THAY src/services/callApi.js)
// Chỉ đổi 1 chỗ: lấy token từ supabase.auth.getSession() thay vì
// Supabase supabase.auth.getSession() để lấy access token. Giữ nguyên toàn bộ
// retry / timeout / NO_AUTO_RETRY / map lỗi. Copy phần còn lại
// từ file callApi.js cũ sang đây, chỉ thay đoạn lấy token.
// ============================================================
import { supabase } from './supabase'

export const API_BASE = import.meta.env.VITE_API_BASE || '/api'

const RETRYABLE_CODES = new Set(['unavailable', 'resource-exhausted', 'deadline-exceeded', 'internal'])

const NO_AUTO_RETRY = new Set([
  'generateOutfits', 'editOutfit', 'havySuggestOutfit', 'analyzeClothing',
  'enhanceClothingAnalysis', 'generateStyleInsight',
  'redeemGiftCode', 'grantCredits', 'sendFeedback',
])

async function withRetry(fn, { maxAttempts = 3, baseDelayMs = 600 } = {}) {
  let lastErr
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try { return await fn() } catch (err) {
      lastErr = err
      const isLast = attempt === maxAttempts
      if (isLast || !RETRYABLE_CODES.has(err.code) || err.name === 'AbortError') throw err
      const delay = baseDelayMs * Math.pow(2, attempt - 1) * (0.8 + Math.random() * 0.4)
      console.warn(`callApi: retry ${attempt}/${maxAttempts - 1} sau ${Math.round(delay)}ms (${err.code})`)
      await new Promise((res) => setTimeout(res, delay))
    }
  }
  throw lastErr
}

export async function callApi(fnName, data = {}, { timeout = 60_000, retry = true, idTokenOverride = null } = {}) {
  if (retry && !NO_AUTO_RETRY.has(fnName)) {
    return withRetry(() => callApi(fnName, data, { timeout, retry: false, idTokenOverride }), {
      maxAttempts: 3,
      baseDelayMs: fnName === 'generateOutfits' || fnName === 'havySuggestOutfit' ? 1000 : 600,
    })
  }

  let idToken = idTokenOverride
  if (!idToken) {
    // Đổi duy nhất chỗ này so với bản cũ.
    const { data: { session } } = await supabase.auth.getSession()
    idToken = session?.access_token || null
    if (!idToken) console.warn('callApi: không lấy được Supabase access token (chưa đăng nhập?)')
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  let response
  try {
    response = await fetch(`${API_BASE}/${fnName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({ data }),
      signal: controller.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    if (err.name === 'AbortError') {
      const timeoutErr = new Error(`AI đang quá tải, vui lòng thử lại sau ít phút (${fnName} timeout ${timeout / 1000}s)`)
      timeoutErr.code = 'deadline-exceeded'
      throw timeoutErr
    }
    const netErr = new Error('Không thể kết nối máy chủ. Kiểm tra internet của bạn.')
    netErr.code = 'unavailable'
    throw netErr
  }

  let json
  try {
    // (v3.1.33) Timeout phải bao cả bước đọc body: fetch đã nhận header
    // thì abort không còn tác dụng, mà body kẹt thì response.json() treo
    // mãi — nút "AI đang chỉnh sửa..." kẹt cứng chính vì vậy. Race body
    // với deadline thay vì chỉ dựa vào AbortController.
    const bodyTimeout = new Promise((_, reject) => {
      setTimeout(() => reject(Object.assign(new Error(`Đọc phản hồi quá lâu (${fnName})`), { code: 'deadline-exceeded' })), timeout)
    })
    json = await Promise.race([response.json(), bodyTimeout])
  } catch (err) {
    clearTimeout(timer)
    if (err?.code === 'deadline-exceeded') throw err
    if (response.status === 502 || response.status === 504) {
      const killedErr = new Error('Máy chủ phản hồi quá chậm hoặc đang khởi động lại. Vui lòng thử lại sau vài giây.')
      killedErr.code = 'deadline-exceeded'
      killedErr.status = response.status
      throw killedErr
    }
    const parseErr = new Error(`Server trả về dữ liệu không hợp lệ (HTTP ${response.status})`)
    parseErr.code = 'internal'
    throw parseErr
  }
  clearTimeout(timer)
  if (!response.ok || json.error) {
    const errPayload = json.error || {}
    const err = new Error(errPayload.message || json.message || `Lỗi không xác định từ ${fnName} (HTTP ${response.status})`)
    err.code = errPayload.code || statusToCode(response.status)
    err.status = errPayload.status || response.status
    err.details = errPayload.details || null
    throw err
  }
  return json.result ?? json.data ?? json
}

export async function invokeBackgroundFunction(fnName, data = {}, { idTokenOverride = null } = {}) {
  let idToken = idTokenOverride
  if (!idToken) {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw Object.assign(new Error('Cần đăng nhập'), { code: 'unauthenticated' })
    idToken = session.access_token
  }
  // (v3.1.33) Trước đây fetch này không có timeout: nếu server kẹt,
  // lời gọi treo mãi và job không bao giờ được claim — user chỉ thấy
  // thanh tiến độ đứng yên. Function tối đa 60s nên abort ở 65s; poll
  // phía sau sẽ tự gọi lại worker và stale detection xử lý tiếp.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 65_000)
  let response
  try {
    response = await fetch(`${API_BASE}/${fnName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ data }),
      signal: controller.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    throw Object.assign(new Error(err?.name === 'AbortError' ? 'Gửi tác vụ nền quá lâu.' : 'Không thể gửi tác vụ nền.'), { code: 'unavailable' })
  }
  clearTimeout(timer)
  if (response.status === 202) return { accepted: true }
  let json = {}
  try { json = await response.json() } catch { /* body không phải JSON */ }
  if (!response.ok || json.error) {
    const payload = json.error || {}
    throw Object.assign(new Error(payload.message || `Không thể gửi tác vụ nền (HTTP ${response.status})`), {
      code: payload.code || statusToCode(response.status), status: response.status,
    })
  }
  return json.result ?? json.data ?? json
}

function statusToCode(status) {
  const map = { 400: 'invalid-argument', 401: 'unauthenticated', 403: 'permission-denied', 404: 'not-found', 409: 'already-exists', 429: 'resource-exhausted', 500: 'internal', 503: 'unavailable' }
  return map[status] || 'unknown'
}
