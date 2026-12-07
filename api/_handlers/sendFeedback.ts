import { logInfo, logWarn, logError } from '../_lib/logger.js';
import { supabase, supabaseAnon } from '../_lib/supabaseAdmin.js';
import { escapeTelegramHtml, sendTelegramMessage } from '../_lib/telegramHelper.js';
import { parseVercelRequest, sendResult } from '../_lib/http.js';

const FEEDBACK_RATE_LIMIT = 5
const FEEDBACK_RATE_WINDOW_MS = 10 * 60 * 1000

// Rate limit theo IP trong bảng feedback_attempts (thay transaction DB cũ):
// id = IP, count tăng trong cửa sổ FEEDBACK_RATE_WINDOW_MS, expires_at = cuối
// cửa sổ. Không dùng transaction — 2 request song song có thể cùng đọc count
// cũ và cùng +1, chấp nhận được với limit feedback.
async function checkFeedbackRateLimit(ip: any) {
  const now = Date.now()
  const { data, error } = await supabase
    .from('feedback_attempts')
    .select('count, expires_at')
    .eq('id', ip)
    .maybeSingle()
  if (error) throw new Error(`Đọc feedback_attempts thất bại: ${error.message}`)

  if (!data || !data.expires_at || now > new Date(data.expires_at).getTime()) {
    const { error: upsertErr } = await supabase
      .from('feedback_attempts')
      .upsert({ id: ip, count: 1, expires_at: new Date(now + FEEDBACK_RATE_WINDOW_MS).toISOString() }, { onConflict: 'id' })
    if (upsertErr) throw new Error(`Ghi feedback_attempts thất bại: ${upsertErr.message}`)
    return { allowed: true }
  }

  if (data.count >= FEEDBACK_RATE_LIMIT) return { allowed: false }
  const { error: updateErr } = await supabase
    .from('feedback_attempts')
    .update({ count: data.count + 1 })
    .eq('id', ip)
  if (updateErr) throw new Error(`Ghi feedback_attempts thất bại: ${updateErr.message}`)
  return { allowed: true }
}

// Xác thực giống withAuth.js (supabaseAnon.auth.getUser) nhưng không chặn:
// token sai thì feedback vẫn được lưu ẩn danh như logic cũ.
async function getVerifiedIdentity(ctx: any) {
  const headers = ctx.headers || {}
  const authorization = headers.authorization || headers.Authorization || ''
  const match = /^Bearer\s+(.+)$/i.exec(authorization)
  if (!match) return null

  try {
    // Như withAuth.js: ưu tiên anon client, fallback sang service_role.
    const verifier = supabaseAnon || supabase
    const { data, error } = await verifier.auth.getUser(match[1])
    if (error || !data?.user) throw new Error(error?.message || 'invalid token')
    return { uid: data.user.id, email: data.user.email || null }
  } catch (e: any) {
    logWarn('sendFeedback', null, 'ID token không hợp lệ; lưu feedback ẩn danh', { error: e.message })
    return null
  }
}

function formatMessage({ type, content, email, userId, url }: any) {
  const safeType = escapeTelegramHtml(type)
  const safeContent = escapeTelegramHtml(content)
  const safeEmail = escapeTelegramHtml(email || 'Ẩn danh')
  const safeUserId = escapeTelegramHtml(userId || 'anonymous')
  const safeUrl = escapeTelegramHtml(url || '/')
  const icon = safeType.includes('Bug') ? '🐛'
    : safeType.includes('Góp ý') ? '💡'
      : safeType.includes('Khen') ? '❤️' : '❓'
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

async function handleRequest(ctx: any): Promise<any> {
  if (ctx.method !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' }
  }

  const headers = ctx.headers || {}
  const clientIp = (headers['x-forwarded-for'] || '').split(',')[0].trim()
    || headers['x-real-ip'] || ctx.clientIp || 'unknown'

  try {
    const rateCheck = await checkFeedbackRateLimit(clientIp)
    if (!rateCheck.allowed) {
      logWarn('sendFeedback', null, 'Rate limit theo IP vượt ngưỡng', { ip: clientIp })
      return {
        statusCode: 429,
        body: JSON.stringify({ error: 'resource-exhausted', message: 'Bạn gửi feedback quá nhiều lần, vui lòng thử lại sau ít phút.' }),
      }
    }
  } catch (e: any) {
    // Bảo đảm rate limiter lỗi tạm thời không chặn người dùng phản hồi.
    logWarn('sendFeedback', null, 'Rate limit check lỗi, cho qua', { error: e.message })
  }

  let payload
  try {
    const parsed = JSON.parse(ctx.bodyText || '{}')
    payload = parsed.data || parsed
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON' }) }
  }

  const { type, content, email, url } = payload
  if (typeof content !== 'string' || content.trim().length < 5 || content.length > 1000) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'invalid-argument', message: 'Nội dung feedback cần từ 5 đến 1000 ký tự' }),
    }
  }

  const identity = await getVerifiedIdentity(ctx)
  const feedbackType = typeof type === 'string' ? type.slice(0, 80) : '❓ Khác'
  let persisted = false
  try {
    // Bảng feedbacks trong 01_schema.sql chỉ có user_id / message / rating —
    // không có cột type, email, platform, userAgent, url như DB cũ cũ.
    // Giữ loại feedback trong message (tiền tố [loại]); email/platform/url/
    // userAgent vẫn đi đầy đủ qua Telegram bên dưới. Nếu muốn lưu đủ cột,
    // thêm cột vào bảng feedbacks rồi mở rộng insert này.
    const { error } = await supabase.from('feedbacks').insert({
      user_id: identity?.uid || null,
      message: `[${feedbackType}] ${content.trim()}`,
      rating: null,
    })
    if (error) throw new Error(error.message)
    persisted = true
    logInfo('sendFeedback', identity?.uid || null, 'Feedback đã lưu Supabase')
  } catch (err: any) {
    logError('sendFeedback', identity?.uid || null, 'Lưu feedback Supabase thất bại', { error: err.message })
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN
  const chatId = process.env.TELEGRAM_CHAT_ID
  let telegram = false
  if (botToken && chatId) {
    try {
      const message = formatMessage({
        type, content: content.trim(), email,
        userId: identity?.uid || 'anonymous', url,
      })
      await sendTelegramMessage(botToken, chatId, message)
      telegram = true
    } catch (err: any) {
      logError('sendFeedback', identity?.uid || null, 'Telegram API error', { error: err.message })
    }
  } else {
    logWarn('sendFeedback', identity?.uid || null, 'Telegram chưa cấu hình; feedback vẫn được lưu nếu Supabase khả dụng')
  }

  if (persisted || telegram) {
    return {
      statusCode: 200,
      body: JSON.stringify({ result: { success: true, persisted, telegram } }),
    }
  }

  return {
    statusCode: 503,
    body: JSON.stringify({ error: 'unavailable', message: 'Không thể lưu hoặc chuyển feedback lúc này. Vui lòng thử lại.' }),
  }
}

export default async function handler(req: any, res: any): Promise<void> {
  const result = await handleRequest(parseVercelRequest(req))
  sendResult(res, result)
}
