'use strict'
const { logInfo, logWarn, logError } = require('./lib/logger')
const { admin }                      = require('./lib/withAuth')
const { escapeTelegramHtml, sendTelegramMessage } = require('./lib/telegramHelper')

const db = admin.firestore()
const FEEDBACK_RATE_LIMIT       = 5
const FEEDBACK_RATE_WINDOW_MS   = 10 * 60 * 1000  // 10 phút

// sendFeedback CỐ Ý không yêu cầu đăng nhập (cho phép feedback ẩn danh) —
// nên không thể rate-limit theo uid như các hàm khác. Giới hạn theo IP thay
// vào đó: tối đa FEEDBACK_RATE_LIMIT lần/FEEDBACK_RATE_WINDOW_MS/địa chỉ IP,
// chống spam thẳng vào Telegram bot của đội (không có bước xác thực nào khác
// chặn được việc này, vì endpoint hoàn toàn public).
async function checkFeedbackRateLimit(ip) {
  const ref = db.collection('feedback_attempts').doc(ip)
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const now  = Date.now()
    const data = snap.exists ? snap.data() : null

    // Cửa sổ cũ đã hết hạn — reset đếm lại từ đầu.
    if (!data || !data.windowStart || (now - data.windowStart.toMillis()) > FEEDBACK_RATE_WINDOW_MS) {
      tx.set(ref, {
        count: 1, windowStart: admin.firestore.Timestamp.now(),
        expiresAt: new Date(now + FEEDBACK_RATE_WINDOW_MS), ip,
      })
      return { allowed: true }
    }

    if (data.count >= FEEDBACK_RATE_LIMIT) return { allowed: false }

    tx.update(ref, { count: admin.firestore.FieldValue.increment(1) })
    return { allowed: true }
  })
}

function formatMessage({ type, content, email, userId, url }) {
  // Escape MỌI field user-controlled — không chỉ content. type/email/url
  // đều đọc trực tiếp từ payload client gửi, cùng rủi ro injection y hệt.
  // userId KHÔNG escape vì nó lấy từ decoded token phía server (nếu có),
  // không phải input tự do — nhưng vẫn escape cho chắc vì payload.userId ở
  // đây thực chất vẫn tới từ client (xem exports.handler dưới, không có
  // bước verify token nào — sendFeedback cho phép cả anonymous), không nên
  // coi là đáng tin hơn các field khác.
  const safeType    = escapeTelegramHtml(type)
  const safeContent = escapeTelegramHtml(content)
  const safeEmail   = escapeTelegramHtml(email || 'Ẩn danh')
  const safeUserId  = escapeTelegramHtml(userId || 'anonymous')
  const safeUrl     = escapeTelegramHtml(url || '/')

  const icon = safeType.includes('Bug') ? '🐛'
    : safeType.includes('Góp ý') ? '💡'
    : safeType.includes('Khen') ? '❤️'
    : '❓'

  const timestamp = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })

  return `${icon} <b>[Lama Stylers Feedback]</b>

<b>Loại:</b> ${safeType}
<b>Nội dung:</b>
${safeContent}

<b>Email:</b> ${safeEmail}
<b>User ID:</b> <code>${safeUserId}</code>
<b>Trang:</b> ${safeUrl}
<b>Thời gian:</b> ${timestamp}`
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' }
  }

  const clientIp =
    event.headers['x-nf-client-connection-ip'] ||
    (event.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    'unknown'

  try {
    const rateCheck = await checkFeedbackRateLimit(clientIp)
    if (!rateCheck.allowed) {
      logWarn('sendFeedback', null, 'Rate limit theo IP vượt ngưỡng', { ip: clientIp })
      return {
        statusCode: 429,
        body: JSON.stringify({ error: 'resource-exhausted', message: 'Bạn gửi feedback quá nhiều lần, vui lòng thử lại sau ít phút.' }),
      }
    }
  } catch (e) {
    // Không chặn feedback thật nếu bước rate-limit tự nó lỗi (Firestore tạm
    // gián đoạn...) — thà để lọt vài request thừa còn hơn chặn nhầm người
    // dùng thật đang cố báo lỗi.
    logWarn('sendFeedback', null, 'Rate limit check lỗi, cho qua', { error: e.message })
  }

  let payload
  try {
    const bodyStr = event.body || '{}'

    const decoded = event.isBase64Encoded
      ? Buffer.from(bodyStr, 'base64').toString('utf8')
      : bodyStr
    const parsed = JSON.parse(decoded)

    payload = parsed.data || parsed
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON' }) }
  }

  const { type, content, email, userId, url } = payload

  if (!content || typeof content !== 'string' || content.trim().length < 3) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'invalid-argument', message: 'Nội dung feedback không hợp lệ' }),
    }
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN
  const chatId   = process.env.TELEGRAM_CHAT_ID

  if (!botToken || !chatId) {

    console.warn('sendFeedback: TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID chưa cấu hình')
    return {
      statusCode: 200,
      body: JSON.stringify({ result: { success: true, telegram: false } }),
    }
  }

  try {
    const message = formatMessage({ type, content: content.trim(), email, userId, url })
    await sendTelegramMessage(botToken, chatId, message)

    return {
      statusCode: 200,
      body: JSON.stringify({ result: { success: true, telegram: true } }),
    }
  } catch (err) {

    logError('sendFeedback', null, 'Telegram API error', { error: err.message })
    return {
      statusCode: 200,
      body: JSON.stringify({ result: { success: true, telegram: false, error: err.message } }),
    }
  }
}
