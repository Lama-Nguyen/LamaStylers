'use strict'

let _sentry = null
function getSentry() {
  if (!_sentry) {
    try { _sentry = require('./sentry') } catch (_) { _sentry = { Sentry: { captureException: () => {}, captureMessage: () => {} }, captureAPIError: () => {} } }
  }
  return _sentry
}

function log(level, module, userId, message, extra = {}) {
  const entry = { timestamp: new Date().toISOString(), level, module, userId: userId || 'system', message, ...extra }
  console.log(JSON.stringify(entry))

  // _skipSentry: cờ tùy chọn cho từng lời gọi cụ thể — mặc định KHÔNG có
  // (undefined/false), giữ nguyên hành vi cũ (luôn gửi Sentry) để không
  // phá vỡ bất kỳ lời gọi logWarn/logError nào đang có trong hệ thống.
  // Chỉ nơi gọi biết rõ đây là cảnh báo informational, không cần alert
  // (ví dụ "fallback Free vì không đọc được doc" — không phải lỗi thật,
  // chỉ là 1 nhánh xử lý bình thường) mới cần tự thêm cờ này để không tốn
  // Sentry quota. Không tự động suy đoán ở đây theo module/message — dễ
  // đoán sai và bỏ lỡ cảnh báo thật cần biết.
  const skipSentry = extra._skipSentry === true
  const { _skipSentry, ...cleanExtra } = extra

  if (!skipSentry) {
    const { Sentry } = getSentry()
    if (level === 'error') {
      Sentry.captureException(new Error(message), { tags: { module }, extra: { userId, ...cleanExtra } })
    } else if (level === 'warn') {
      Sentry.captureMessage(message, 'warning', { tags: { module }, extra: { userId, ...cleanExtra } })
    }
  }
  return entry
}

const logInfo  = (m, u, msg, ex) => log('info',  m, u, msg, ex)
const logWarn  = (m, u, msg, ex) => log('warn',  m, u, msg, ex)
const logError = (m, u, msg, ex) => log('error', m, u, msg, ex)

function logAPIError(endpoint, statusCode, error, userId, extra = {}) {
  logError('api', userId, `${endpoint} → ${statusCode}`, { endpoint, statusCode, error: error?.message, ...extra })
  Promise.resolve(getSentry().captureAPIError(endpoint, statusCode, error, userId))
    .catch(e => console.error('[logger] captureAPIError thất bại:', e.message))
}

module.exports = { log, logInfo, logWarn, logError, logAPIError }
