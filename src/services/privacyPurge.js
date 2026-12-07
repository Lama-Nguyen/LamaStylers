// privacyPurge — tự dọn dữ liệu tách nền khỏi máy người dùng.
//
// Bối cảnh: tách nền chạy HOÀN TOÀN trên máy người dùng (trình duyệt tải
// model AI ~53MB về rồi xử lý bằng CPU/WASM tại chỗ, ảnh không gửi lên
// server). Model + WASM nằm trong bộ nhớ đệm của trình duyệt (HTTP cache,
// Cache Storage, service worker) — nếu không dọn, nó ở lại máy user mãi
// dù họ đã xoá tài khoản hay bỏ app nhiều tháng.
//
// Hai thời điểm tự dọn (v3.1.27):
//  1. Xoá tài khoản — authService.deleteAccount() gọi purgeLocalModelData
//    ({ full: true }) sau khi server xoá dữ liệu xong, trước khi đăng xuất.
//  2. Lâu không dùng — checkInactivityPurge() chạy mỗi lần app khởi động:
//     quá 90 ngày không mở app thì dọn phần cache (giữ lại đăng nhập).
//
// Cơ chế dọn (best-effort, không bao giờ throw — lỗi nào cũng nuốt để
// không chặn luồng chính):
//  - Cache Storage API: xoá mọi cache (nơi service worker có thể giữ file).
//  - Service worker: unregister (ngừng phục vụ file cũ khi offline).
//  - IndexedDB: xoá mọi database của origin.
//  - localStorage: full → clear hết; cache-only → chỉ xoá key của app.
//  - HTTP cache (nơi model 53MB thực sự nằm — JS không xoá trực tiếp
//    được): gọi /api/clearSiteData để server trả header Clear-Site-Data,
//    trình duyệt tự xoá cache/storage của origin khi nhận response này.

export const INACTIVITY_DAYS = 90
export const LAST_ACTIVE_KEY = 'lama_last_active_v1'

// Các key localStorage của app (ngoài key sb-* của Supabase Auth).
const APP_KEY_PREFIXES = ['lama_', 'lamaStyler', 'weather_']
const APP_KEY_NAMES = [
  'lama_stylers_weather_location_v1',
  'onboarding_done_v1',
  'havy_chat_gemini_key',
]

function safeLS() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

// Hàm thuần (để unit test): có nên dọn vì lâu không dùng?
export function shouldPurge(lastActiveMs, nowMs = Date.now(), days = INACTIVITY_DAYS) {
  if (!lastActiveMs || typeof lastActiveMs !== 'number' || Number.isNaN(lastActiveMs)) return false
  if (nowMs <= lastActiveMs) return false
  return (nowMs - lastActiveMs) > days * 24 * 60 * 60 * 1000
}

export function recordActivity(nowMs = Date.now()) {
  const ls = safeLS()
  if (!ls) return
  try { ls.setItem(LAST_ACTIVE_KEY, String(nowMs)) } catch { /* đầy/bị chặn thì thôi */ }
}

function removeAppLocalStorageKeys() {
  const ls = safeLS()
  if (!ls) return 0
  let removed = 0
  try {
    const keys = []
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i)
      if (k) keys.push(k)
    }
    for (const k of keys) {
      const isApp = APP_KEY_NAMES.includes(k)
        || APP_KEY_PREFIXES.some((p) => k.startsWith(p))
        || k.startsWith('lama_outfit_job_')
      if (isApp) { ls.removeItem(k); removed++ }
    }
  } catch { /* ignore */ }
  return removed
}

async function clearCaches() {
  if (typeof caches === 'undefined') return 0
  let n = 0
  try {
    const names = await caches.keys()
    for (const name of names) {
      if (await caches.delete(name)) n++
    }
  } catch { /* ignore */ }
  return n
}

async function unregisterServiceWorkers() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return 0
  let n = 0
  try {
    const regs = await navigator.serviceWorker.getRegistrations()
    for (const reg of regs) {
      if (await reg.unregister()) n++
    }
  } catch { /* ignore */ }
  return n
}

async function clearIndexedDB() {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return 0
  let n = 0
  try {
    const dbs = await indexedDB.databases()
    for (const db of dbs) {
      if (!db?.name) continue
      await new Promise((resolve) => {
        const req = indexedDB.deleteDatabase(db.name)
        req.onsuccess = () => { n++; resolve() }
        req.onerror = () => resolve()
        req.onblocked = () => resolve()
      })
    }
  } catch { /* ignore */ }
  return n
}

async function requestClearSiteData(scope) {
  // Gọi server để nhận header Clear-Site-Data — cách duy nhất từ JS để
  // xoá HTTP cache (nơi model tách nền 53MB nằm). Best-effort: lỗi thì thôi.
  try {
    const { callApi } = await import('./callApi.js')
    await callApi('clearSiteData', { scope }, { retry: false, timeout: 10_000 })
    return true
  } catch {
    return false
  }
}

// Dọn dữ liệu tách nền khỏi máy. full=true (xoá tài khoản): dọn cả
// localStorage (kể cả phiên đăng nhập còn sót). full=false (lâu không
// dùng): chỉ dọn cache, giữ đăng nhập và tuỳ chọn của user.
export async function purgeLocalModelData({ full = false } = {}) {
  const report = { caches: 0, serviceWorkers: 0, indexedDB: 0, localKeys: 0, server: false }
  try {
    report.caches = await clearCaches()
    report.serviceWorkers = await unregisterServiceWorkers()
    report.indexedDB = await clearIndexedDB()
    if (full) {
      const ls = safeLS()
      try { ls?.clear() } catch { /* ignore */ }
      report.localKeys = -1 // clear hết, không đếm
    } else {
      report.localKeys = removeAppLocalStorageKeys()
    }
    report.server = await requestClearSiteData(full ? 'all' : 'cache')
  } catch { /* không bao giờ throw */ }
  try { console.info('[privacy] đã dọn dữ liệu tách nền:', report) } catch { /* ignore */ }
  return report
}

// Chạy mỗi lần app khởi động (từ useAuth): ghi dấu lần dùng này, và nếu
// lần dùng trước cách đây quá INACTIVITY_DAYS thì dọn cache tách nền.
export async function checkInactivityPurge(nowMs = Date.now()) {
  const ls = safeLS()
  if (!ls) return { status: 'unsupported' }
  let last = null
  try {
    const raw = ls.getItem(LAST_ACTIVE_KEY)
    last = raw ? Number(raw) : null
  } catch { /* ignore */ }
  if (last === null) {
    recordActivity(nowMs)
    return { status: 'first-run' }
  }
  if (shouldPurge(last, nowMs)) {
    await purgeLocalModelData({ full: false })
    recordActivity(nowMs)
    return { status: 'purged', lastActiveMs: last }
  }
  recordActivity(nowMs)
  return { status: 'active' }
}
