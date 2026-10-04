'use strict'

let Sentry
try {
  Sentry = require('@sentry/node')
  Sentry.init({
    dsn: process.env.SENTRY_DSN_SERVER || process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'production',
    tracesSampleRate: 0.1,
    beforeSend(event) { return event },
  })
} catch (_) {

  Sentry = {
    captureException: (e) => console.error('[Sentry stub]', e?.message),
    captureMessage: (m) => console.warn('[Sentry stub]', m),
    wrapAsyncFunction: (fn) => fn,
  }
}

function captureException(error, context = {}) {
  Sentry.captureException(error, { tags: context.tags || {}, extra: context.extra || {} })
}

function captureAIError(provider, error, promptLength = 0) {
  const msg = error?.message || String(error)
  if (msg.includes('@') || msg.includes('api_key')) return
  Sentry.captureException(error, {
    tags: { error_type: 'ai_provider_error', provider },
    extra: { provider, error_message: msg, prompt_length: promptLength, timestamp: new Date().toISOString() },
  })
}

// Firestore-backed thay vì biến in-memory — biến module-level KHÔNG hoạt
// động đúng trên Netlify Functions/Lambda: mỗi cold start là 1 process mới,
// nhiều instance có thể chạy song song với bộ nhớ RIÊNG BIỆT, nên count
// gần như không bao giờ đếm đúng tổng lỗi thật trên toàn hệ thống (mỗi lỗi
// dễ rơi vào 1 instance khác nhau) — _alertOnHighErrorRate gần như không
// bao giờ trigger dù tổng lỗi thực tế đã cao, tạo cảm giác an toàn giả tạo.
// Dùng Firestore transaction, cùng pattern rate_limits/generation_locks đã
// có sẵn trong hệ thống — counter chia sẻ đúng giữa mọi instance.
//
// Lazy-require admin để tránh vòng phụ thuộc (firebaseAdmin.js không import
// sentry.js, nhưng an toàn hơn không import thẳng ở module-level nếu sau
// này thứ tự load thay đổi) và để hàm này không throw ngay khi module chưa
// sẵn sàng lúc import — chỉ throw (được catch nội bộ) lúc thực sự gọi.
let _errorCounterDb = null
function _getErrorCounterDb() {
  if (!_errorCounterDb) {
    _errorCounterDb = require('firebase-admin').firestore()
  }
  return _errorCounterDb
}

async function captureAPIError(endpoint, statusCode, error, userId) {
  const key = `${endpoint}_${statusCode}`

  // Đếm lỗi qua Firestore transaction — tự bọc try/catch, không để lỗi ở
  // đây (Firestore tạm thời down, quota hết...) làm hỏng luồng report lỗi
  // chính (Sentry.captureException bên dưới vẫn phải chạy dù phần đếm này
  // fail). logger.js gọi hàm này KHÔNG await (fire-and-forget theo đúng
  // thiết kế cũ), nên lỗi async ở đây phải tự xử lý trọn vẹn nội bộ.
  try {
    const db = _getErrorCounterDb()
    const ref = db.collection('_error_counters').doc(key)
    const count = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const now = Date.now()
      const data = snap.exists ? snap.data() : null
      const resetAt = data?.resetAt ?? 0
      const current = (data && now <= resetAt) ? (data.count || 0) : 0
      const newCount = current + 1
      tx.set(ref, {
        count: newCount,
        resetAt: (data && now <= resetAt) ? resetAt : now + 3600_000,
        endpoint, statusCode,
        updatedAt: now,
      }, { merge: true })
      return newCount
    })

    if (count > 3) {
      _alertOnHighErrorRate(endpoint, statusCode, count).catch(e =>
        console.error('[sentry] _alertOnHighErrorRate thất bại:', e.message)
      )
    }
  } catch (e) {
    console.error('[sentry] captureAPIError counter thất bại (Sentry vẫn tiếp tục):', e.message)
  }

  Sentry.captureException(error, {
    tags: { error_type: 'api_error', endpoint, status_code: statusCode },
    extra: { endpoint, statusCode, userId },
  })
}

async function _alertOnHighErrorRate(endpoint, statusCode, count) {
  const text = `🚨 High error rate: ${endpoint} (${statusCode}) — ${count} errors/hour`
  const tok = process.env.TELEGRAM_BOT_TOKEN
  const cid = process.env.TELEGRAM_CHAT_ID
  if (!tok || !cid) return
  try {
    await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cid, text }),
    })
  } catch (e) { console.error('Alert send failed:', e.message) }
}

module.exports = { Sentry, captureException, captureAIError, captureAPIError }
