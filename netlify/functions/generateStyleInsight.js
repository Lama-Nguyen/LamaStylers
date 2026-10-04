'use strict'

const { logInfo, logError, logWarn }     = require('./lib/logger')
const { withAuth, HttpsError, admin }    = require('./lib/withAuth')
const { withTimeoutGuard }               = require('./lib/withTimeout')
const { GoogleGenerativeAI }             = require('@google/generative-ai')
const { callGeminiWithRetry }            = require('./lib/geminiService')
const { buildGenerateStyleInsightPrompt } = require('./lib/aiPrompts')
const { checkAndConsumeRateLimit, refundRateLimit } = require('./lib/rateLimits')

const db = admin.firestore()

async function readIsPremium(uid) {
  try {
    const snap = await db.collection('users').doc(uid).get()
    if (!snap.exists) return false
    const data = snap.data()
    const expiry = data.premiumExpiry
    const expired = expiry?.toDate?.() instanceof Date && expiry.toDate() < new Date()
    return data.isPremium === true && !expired
  } catch (e) {
    logWarn('generateStyleInsight', uid, 'Không đọc được users doc, fallback Free', { error: e.message })
    return false
  }
}

function parseStyleJson(rawText) {
  const cleaned = String(rawText || '').replace(/```json|```/g, '').trim()
  const start = cleaned.indexOf('{')
  const end   = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error('Không tìm thấy JSON trong phản hồi AI')
  return JSON.parse(cleaned.slice(start, end + 1))
}

const vercelHandler = withAuth(async (request) => {
  const uid = request.auth.uid
  const { items, outfits, userApiKey } = request.data

  if (!Array.isArray(items) || items.length === 0) {
    throw new HttpsError('invalid-argument', 'Tủ đồ trống, chưa có gì để phân tích')
  }

  // Đọc isPremium TRƯỚC để áp đúng limit free/premium (checkAndConsumeRateLimit
  // cần biết isPremium ngay từ lúc consume, không phải chỉ để chọn model AI).
  const isPremium = await readIsPremium(uid)

  // Consume TRƯỚC khi gọi AI (transaction, giữ đúng "chỗ" trong quota),
  // refund nếu AI thất bại — đúng pattern rateConsumed đã dùng ở
  // analyzeClothing.js. Trước đây check-only rồi consume SAU cả 1 lệnh AI
  // (tối đa 8.5s ở giữa): 2 request đua nhau đều pass check, đều tốn 1 lần
  // gọi Gemini free-tier (quota hiếm), dù cuối cùng consumeRateLimit's
  // transaction vẫn tự bảo vệ đúng con số (không sai lệch dữ liệu) — chỉ
  // là lãng phí AI call cho request chắc chắn bị từ chối ngay sau đó.
  const consumeResult = await checkAndConsumeRateLimit(uid, 'STYLE_INSIGHT', isPremium)
  if (!consumeResult.allowed) {
    throw new HttpsError(
      'resource-exhausted',
      `Bạn đã dùng hết ${consumeResult.limit} lượt phân tích phong cách hôm nay. Reset lúc 00:00 giờ VN 🌙`
    )
  }
  let rateConsumed = true

  const prompt = buildGenerateStyleInsightPrompt(items, Array.isArray(outfits) ? outfits : [])

  let parsed
  try {
    const rawText = await withTimeoutGuard(
      async () => {
        const hasUserKey = typeof userApiKey === 'string' && userApiKey.trim().length > 10
        if (hasUserKey) {
          // User dùng API key cá nhân — gọi trực tiếp, không qua chuỗi model chung
          const genAI = new GoogleGenerativeAI(userApiKey.trim())
          const model = genAI.getGenerativeModel({
            model: 'gemini-2.0-flash',
            generationConfig: { temperature: 0.6, maxOutputTokens: 800, responseMimeType: 'application/json' },
          })
          const result = await model.generateContent(prompt)
          return result.response.text()
        }
        // Dùng đúng chuỗi model + fallback chuẩn của hệ thống (GEMINI_CONFIGS.style_insight)
        // thay vì gọi thẳng 1 model cố định như trước — nếu model đầu bận/lỗi sẽ tự chuyển tiếp.
        if (!process.env.GEMINI_API_KEY) {
          throw new Error('Dịch vụ AI chưa sẵn sàng')
        }
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
        return await callGeminiWithRetry(genAI, 'style_insight', isPremium, async (model) => {
          const result = await model.generateContent(prompt)
          return result.response.text()
        })
      },
      8_500,
      'Phân tích phong cách mất quá nhiều thời gian. Vui lòng thử lại sau nhé!'
    )
    parsed = parseStyleJson(rawText)
    rateConsumed = false
  } catch (e) {
    if (rateConsumed) {
      await refundRateLimit(uid, 'STYLE_INSIGHT').catch(err =>
        logWarn('generateStyleInsight', uid, 'refundRateLimit thất bại (không chặn)', { error: err.message })
      )
    }
    if (e.code === 'deadline-exceeded') throw new HttpsError('deadline-exceeded', e.message)
    logError('generateStyleInsight', uid, 'Unexpected error', { error: e.message })
    throw new HttpsError('internal', 'Không thể phân tích phong cách lúc này. Thử lại sau nhé!')
  }

  logInfo('generateStyleInsight', uid, 'Phân tích thành công', { styleConclusion: parsed.style_conclusion })

  return {
    style_conclusion:    parsed.style_conclusion    || null,
    description:         parsed.description         || null,
    color_palette:        Array.isArray(parsed.color_palette) ? parsed.color_palette : [],
    key_characteristics:  Array.isArray(parsed.key_characteristics) ? parsed.key_characteristics : [],
    recommendations:      parsed.recommendations     || null,
    // Giữ field `insight` để tương thích ngược với bất kỳ chỗ nào frontend cũ còn đọc field này
    insight:              parsed.description         || null,
  }
})

const { toNetlifyHandler } = require('./lib/netlifyAdapter')
exports.handler = toNetlifyHandler(vercelHandler)
