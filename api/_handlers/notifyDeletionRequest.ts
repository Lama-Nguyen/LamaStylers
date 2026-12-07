import { withAuth, HttpsError } from '../_lib/withAuth.js';
import { logWarn, logError } from '../_lib/logger.js';
import { escapeTelegramHtml, sendTelegramMessage } from '../_lib/telegramHelper.js';

// notifyDeletionRequest — CHỈ gửi cảnh báo Telegram, KHÔNG ghi gì vào
// DB cũ (deletion_requests đã được client ghi trực tiếp trước đó, xem
// SettingsPage.jsx handleSubmitDelReq — collection này client tự ghi được
// theo DB cũ.rules, không qua Vercel Function nào).
//
// Trước đây: deletion_requests chỉ nằm im trong DB cũ, không có gì chủ
// động báo cho đội vận hành — nếu không ai định kỳ tự vào DB cũ Console
// kiểm tra, yêu cầu có thể bị treo quá 30 ngày làm việc mà không ai biết
// (rủi ro tuân thủ Nghị định 13/2023/NĐ-CP). Hàm này lấp khoảng trống đó,
// theo đúng pattern sendFeedback.js đã dùng cho việc relay Telegram.
const handler = withAuth(async (request: any) => {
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

  const safeTypes = types.map((t: any) => escapeTelegramHtml(String(t))).join(', ')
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
  } catch (e: any) {
    logError('notifyDeletionRequest', uid, 'Gửi Telegram thất bại', { error: e.message })
    // Không throw — yêu cầu xoá đã được ghi vào DB cũ trước đó rồi, đây
    // chỉ là bước cảnh báo phụ, không nên khiến user thấy lỗi vì bước này.
    return { success: true, telegram: false, error: e.message }
  }
})

export default handler
