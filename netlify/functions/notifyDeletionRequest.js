'use strict'

const { withAuth, HttpsError }         = require('./lib/withAuth')
const { toNetlifyHandler }            = require('./lib/netlifyAdapter')
const { logWarn, logError }           = require('./lib/logger')
const { escapeTelegramHtml, sendTelegramMessage } = require('./lib/telegramHelper')

// notifyDeletionRequest — CHỈ gửi cảnh báo Telegram, KHÔNG ghi gì vào
// Firestore (deletion_requests đã được client ghi trực tiếp trước đó, xem
// SettingsPage.jsx handleSubmitDelReq — collection này client tự ghi được
// theo firestore.rules, không qua Netlify Function nào).
//
// Trước đây: deletion_requests chỉ nằm im trong Firestore, không có gì chủ
// động báo cho đội vận hành — nếu không ai định kỳ tự vào Firestore Console
// kiểm tra, yêu cầu có thể bị treo quá 30 ngày làm việc mà không ai biết
// (rủi ro tuân thủ Nghị định 13/2023/NĐ-CP). Hàm này lấp khoảng trống đó,
// theo đúng pattern sendFeedback.js đã dùng cho việc relay Telegram.
const handler = withAuth(async (request) => {
  const { uid }   = request.auth
  const { types, note } = request.data || {}

  if (!Array.isArray(types) || types.length === 0) {
    throw new HttpsError('invalid-argument', 'Thiếu danh sách loại dữ liệu cần xoá')
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN
  const chatId   = process.env.TELEGRAM_CHAT_ID

  if (!botToken || !chatId) {
    logWarn('notifyDeletionRequest', uid, 'TELEGRAM_BOT_TOKEN/CHAT_ID chưa cấu hình — bỏ qua', {})
    return { success: true, telegram: false }
  }

  const safeTypes = types.map(t => escapeTelegramHtml(String(t))).join(', ')
  const safeNote  = note ? escapeTelegramHtml(String(note).slice(0, 500)) : '(không có)'
  const timestamp = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })

  const message = `🗑️ <b>[Lama Stylers] Yêu cầu xoá dữ liệu mới</b>

<b>User ID:</b> <code>${escapeTelegramHtml(uid)}</code>
<b>Loại dữ liệu:</b> ${safeTypes}
<b>Ghi chú:</b> ${safeNote}
<b>Thời gian:</b> ${timestamp}

⏰ Cần xử lý trong vòng 30 ngày làm việc theo Nghị định 13/2023/NĐ-CP.`

  try {
    await sendTelegramMessage(botToken, chatId, message)
    return { success: true, telegram: true }
  } catch (e) {
    logError('notifyDeletionRequest', uid, 'Gửi Telegram thất bại', { error: e.message })
    // Không throw — yêu cầu xoá đã được ghi vào Firestore trước đó rồi, đây
    // chỉ là bước cảnh báo phụ, không nên khiến user thấy lỗi vì bước này.
    return { success: true, telegram: false, error: e.message }
  }
})

exports.handler = toNetlifyHandler(handler)
