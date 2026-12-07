// analyzeDeep — "Phân tích sâu" (v3.1.27): tính năng CHỈ Premium, là lý
// do để sở hữu Premium (không phải "không giới hạn lượt" — coi như
// unlimited credit không tồn tại).
//
// Khác với "Phân tích Chi tiết" (mô tả sâu về BẢN THÂN món đồ: form,
// chất liệu, mùa, dịp), endpoint này trả về những gì LÀM ĐƯỢC với món đồ:
// gợi ý 3 outfit hoàn chỉnh dùng CHÍNH các món trong tủ đồ của user
// (đọc từ Supabase phía server — AI không được bịa món user không có),
// màu hợp, mẹo chăm sóc, nhận xét phong cách.
//
// POST /api/analyzeDeep { data: { imageBase64, imageUrl, analysis? } }
//  - imageBase64: ảnh món đồ (data URL hoặc base64 thuần).
//  - imageUrl: thay cho imageBase64 khi gọi từ chi tiết món đồ đã lưu —
//    chỉ chấp nhận ảnh Cloudinary của chính app (tránh SSRF), server tự tải.
//  - analysis: kết quả phân tích cơ bản (type/color/material...) — có thì
//    prompt chính xác hơn, không có thì AI tự đọc từ ảnh.
// Trả { deepInsight: { outfit_ideas, color_matches, care_tips, style_note } }.
// Free gọi → 403. Premium không bị giới hạn lượt (không consume rate).

import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { buildDeepAnalysisPrompt } from '../_lib/aiPrompts.js';
import { callVisionWithFallbacks } from '../_lib/visionFallback.js';
import { logInfo, logWarn, logError } from '../_lib/logger.js';
import { withTimeoutGuard } from '../_lib/withTimeout.js';
import { detectMimeType } from '../_lib/imageMime.js';

async function readIsPremium(uid: any) {
  try {
    const { data, error } = await supabase.from('profiles').select('is_premium, premium_expiry').eq('id', uid).single()
    if (error || !data) return false
    const expiry = data.premium_expiry ? new Date(data.premium_expiry) : null
    const expired = expiry instanceof Date && !isNaN(expiry.getTime()) && expiry < new Date()
    return data.is_premium === true && !expired
  } catch (e: any) {
    logWarn('analyzeDeep', uid, 'Không đọc được profiles row, fallback Free', { error: e.message })
    return false
  }
}

function tryParseJSON(text: any) {
  const cleaned = String(text || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/, '')
    .replace(/```\s*$/, '')
    .trim()
  try {
    return JSON.parse(cleaned)
  } catch (_: any) {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start !== -1 && end > start) return JSON.parse(cleaned.slice(start, end + 1))
    throw _
  }
}

function cleanStr(v: any, max = 120) {
  if (!v || typeof v !== 'string') return ''
  return v.trim().slice(0, max)
}

function cleanStrArray(arr: any, max = 4, strMax = 80) {
  if (!Array.isArray(arr)) return []
  return arr.map((x: any) => cleanStr(x, strMax)).filter(Boolean).slice(0, max)
}

// Chỉ giữ những gì AI trả đúng dạng; sai dạng → mảng rỗng (UI ẩn mục đó).
function normalizeDeepInsight(raw: any) {
  const ideas = Array.isArray(raw?.outfit_ideas) ? raw.outfit_ideas.slice(0, 3) : []
  return {
    outfit_ideas: ideas.map((idea: any) => ({
      title: cleanStr(idea?.title, 60) || 'Outfit gợi ý',
      occasion: cleanStr(idea?.occasion, 40),
      items: cleanStrArray(idea?.items, 4, 60),
      note: cleanStr(idea?.note, 200),
    })).filter((idea: any) => idea.items.length > 0),
    color_matches: cleanStrArray(raw?.color_matches, 4, 40),
    care_tips: cleanStrArray(raw?.care_tips, 3, 200),
    style_note: cleanStr(raw?.style_note, 300),
  }
}

const vercelHandler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { imageBase64, imageUrl, analysis } = request.data || {}

  const isPremium = await readIsPremium(uid)
  if (!isPremium) {
    throw new HttpsError('permission-denied', 'Phân tích sâu chỉ dành cho Premium. Nâng cấp Premium để gợi ý outfit từ chính tủ đồ của bạn ✨')
  }

  // (v3.1.31) Gọi từ chi tiết món đồ đã lưu: client chỉ gửi URL ảnh, server
  // tự tải (tránh CORS phía trình duyệt). Chỉ chấp nhận ảnh Cloudinary của
  // chính app — URL lạ bị từ chối để tránh SSRF.
  let base64Data: string | undefined
  let mimeType = 'image/jpeg'
  if (typeof imageUrl === 'string' && imageUrl) {
    if (!imageUrl.startsWith('https://res.cloudinary.com/')) {
      throw new HttpsError('invalid-argument', 'Chỉ hỗ trợ ảnh trong tủ đồ')
    }
    let fetched: Response
    try {
      fetched = await fetch(imageUrl, { signal: AbortSignal.timeout(15_000) })
    } catch (e: any) {
      throw new HttpsError('invalid-argument', 'Không tải được ảnh món đồ')
    }
    if (!fetched.ok) throw new HttpsError('invalid-argument', 'Không tải được ảnh món đồ')
    const buf = Buffer.from(await fetched.arrayBuffer())
    if (buf.length < 100) throw new HttpsError('invalid-argument', 'Ảnh không hợp lệ hoặc quá nhỏ')
    base64Data = buf.toString('base64')
    const ct = (fetched.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (ct.startsWith('image/')) mimeType = ct
  } else {
    base64Data = typeof imageBase64 === 'string' && imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64
    if (!base64Data || base64Data.length < 100) {
      throw new HttpsError('invalid-argument', 'Ảnh không hợp lệ hoặc quá nhỏ')
    }
    mimeType = detectMimeType(imageBase64).mimeType
  }

  // Tủ đồ của user (server đọc — client không cần gửi, không bịa được).
  let wardrobeItems: any[] = []
  try {
    const { data, error } = await supabase
      .from('clothing_items')
      .select('type, color, category, display_name')
      .eq('user_id', uid)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(40)
    if (!error && Array.isArray(data)) wardrobeItems = data
  } catch (e: any) {
    logWarn('analyzeDeep', uid, 'Không đọc được tủ đồ, gợi ý không kèm món trong tủ', { error: e.message })
  }

  const prompt = buildDeepAnalysisPrompt(analysis || {}, wardrobeItems)

  // (v3.1.28) Trước đây Phân tích sâu CHỈ dùng Gemini — Gemini 503 là
  // chết luôn. Giờ đi qua cùng chuỗi fallback như phân tích thường.
  let rawText: string
  try {
    const { text } = await withTimeoutGuard(
      async () => callVisionWithFallbacks({
        useCase: 'deep_analysis',
        isPremium: true,
        prompt,
        base64Data,
        mimeType,
      }),
      50_000,
      'Phân tích sâu mất quá nhiều thời gian. Vui lòng thử lại 📸'
    )
    rawText = text
  } catch (e: any) {
    logError('analyzeDeep', uid, 'Tất cả tầng phân tích sâu đều thất bại', { error: e.message })
    throw new HttpsError('internal', 'Không thể phân tích sâu lúc này. Vui lòng thử lại.')
  }

  let parsed: any
  try {
    parsed = tryParseJSON(rawText)
  } catch (e: any) {
    logError('analyzeDeep', uid, 'JSON parse thất bại', { error: e.message, rawHead: String(rawText || '').slice(0, 200) })
    throw new HttpsError('internal', 'AI trả về dữ liệu không hợp lệ. Vui lòng thử lại.')
  }

  const deepInsight = normalizeDeepInsight(parsed)
  logInfo('analyzeDeep', uid, 'Phân tích sâu thành công', {
    ideas: deepInsight.outfit_ideas.length,
    wardrobeSize: wardrobeItems.length,
  })
  return { deepInsight }
})

export default vercelHandler
