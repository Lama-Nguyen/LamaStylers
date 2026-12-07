import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { checkAndConsumeRateLimit, refundRateLimit } from '../_lib/rateLimits.js';
import { buildAnalyzeClothingPrompt } from '../_lib/aiPrompts.js';
import { callVisionWithFallbacks } from '../_lib/visionFallback.js';
import { logInfo, logWarn, logError } from '../_lib/logger.js';
import { withTimeoutGuard } from '../_lib/withTimeout.js';
import { COLORS, MATERIALS, STYLE_TAGS } from '../_lib/constants.js';
import { detectMimeType } from '../_lib/imageMime.js';
import { normalizeCategory } from '../_lib/clothingCategory.js';

const COLORS_LIST    = Object.values(COLORS)
const MATERIALS_LIST = Object.values(MATERIALS)
const STYLE_TAGS_LIST = Object.values(STYLE_TAGS)
// Chi tiết phân tích mới (nâng cấp 29/11/2026) — validate giống hệt cách
// colour/material đã làm: chỉ chấp nhận giá trị trong danh sách đóng,
// còn lại trả null/[] thay vì tin chuỗi tự do của AI.
const SILHOUETTES = ['a-line', 'straight', 'fitted', 'relaxed', 'oversized', 'flared', 'bodycon', 'trapeze']
const FABRIC_WEIGHTS = ['light', 'medium', 'heavy']
const HARMONY_TYPES = ['complementary', 'analogous', 'monochromatic', 'neutral', 'contrast']

async function readIsPremium(uid: any) {
  try {
    const { data, error } = await supabase.from('profiles').select('is_premium, premium_expiry').eq('id', uid).single()
    if (error || !data) return false
    const expiry = data.premium_expiry ? new Date(data.premium_expiry) : null
    const expired = expiry instanceof Date && !isNaN(expiry.getTime()) && expiry < new Date()
    return data.is_premium === true && !expired
  } catch (e: any) {
    logWarn('analyzeClothing', uid, 'Không đọc được profiles row, fallback Free', { error: e.message })
    return false
  }
}

// Khóa chống chạy song song qua bảng generation_locks (id text PK).
// Acquire = insert; trùng PK + chưa hết hạn = đang bị khóa; hết hạn thì
// takeover bằng update có điều kiện expires_at <= now (chỉ 1 bên thắng).
async function acquireGenerationLock(lockId: any, uid: any, ttlMs: any) {
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()
  const { error } = await supabase.from('generation_locks')
    .insert({ id: lockId, user_id: uid, expires_at: expiresAt })
  if (!error) return true
  if (error.code !== '23505') throw error
  const { data: updated, error: updErr } = await supabase.from('generation_locks')
    .update({ user_id: uid, expires_at: expiresAt })
    .eq('id', lockId).lte('expires_at', new Date().toISOString()).select('id')
  if (updErr) throw updErr
  return Array.isArray(updated) && updated.length > 0
}

async function releaseGenerationLock(lockId: any) {
  await supabase.from('generation_locks').delete().eq('id', lockId)
}

function tryParseJSON(text: any) {
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/, '')
    .replace(/```\s*$/, '')
    .trim()
  try {
    return JSON.parse(cleaned)
  } catch (_: any) {
    // (v3.1.10) Model đôi khi trả thêm lời dẫn trước/sau JSON dù đã ép
    // responseMimeType — cắt lấy đúng khối {...} ngoài cùng rồi parse lại.
    // Log 01/12/2026: lite trả lời nhưng parse lần 1 thất bại.
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start !== -1 && end > start) return JSON.parse(cleaned.slice(start, end + 1))
    throw _
  }
}

const vercelHandler = withAuth(async (request: any) => {
  const { uid } = request.auth

  // Chống spam: chặn 2 request phân tích ảnh cùng lúc từ chính user này
  // (trước đây chỉ generateOutfits/editOutfit có khoá này, analyzeClothing thì không).
  const lockId = `${uid}_analyzeClothing`
  const acquired = await acquireGenerationLock(lockId, uid, 30_000)
  if (!acquired) {
    throw new HttpsError('already-exists', 'Đang có yêu cầu phân tích ảnh khác. Vui lòng chờ.')
  }

  try {
    return await analyzeClothingCore(request)
  } finally {
    await releaseGenerationLock(lockId).catch(() => {})
  }
})

const analyzeClothingCore = async (request: any) => {
  const { uid } = request.auth

  const { imageBase64, userApiKey } = request.data
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new HttpsError('invalid-argument', 'Thiếu imageBase64')
  }

  const { mimeType, isDetected } = detectMimeType(imageBase64)
  if (!isDetected) {
    // Phụ thuộc hoàn toàn vào định dạng ảnh user tự upload, không liên quan
    // sức khỏe hệ thống backend — informational, không cần tốn logger quota.
    logWarn('analyzeClothing', uid, 'MIME type không detect được, fallback image/jpeg', {
      prefix: imageBase64.substring(0, 30),
      _skipLogger: true,
    })
  }

  const base64Data = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64
  if (!base64Data || base64Data.length < 100) {
    throw new HttpsError('invalid-argument', 'Ảnh không hợp lệ hoặc quá nhỏ')
  }

  const isPremium = await readIsPremium(uid)

  // ── Consume rate SAU khi đã validate input hợp lệ ──
  // Trước đây consume xảy ra trước validate imageBase64 — imageBase64 rỗng/thiếu
  // vẫn bị trừ 1 lượt trước khi throw invalid-argument, trừ lượt oan cho request
  // không bao giờ có cơ hội gọi AI thật.
  const rateCheck = await checkAndConsumeRateLimit(uid, 'ANALYZE_CLOTHING', isPremium)
  if (!rateCheck.allowed) {
    throw new HttpsError(
      'resource-exhausted',
      `Bạn đã dùng hết lượt phân tích ảnh hôm nay (${rateCheck.limit}/ngày). Lượt mới lúc 00:00 giờ VN nhé 🌙`
    )
  }
  // Flag: true = đã consume, cần refund nếu fail trước khi phân tích xong.
  // Trước đây không có flag này — nếu Gemini + OpenRouter đều fail, hoặc
  // JSON parse thất bại hoàn toàn (cả 2 lần thử), lượt vẫn bị trừ dù
  // user không nhận được kết quả phân tích nào.
  let rateConsumed = true

  const apiKey = (typeof userApiKey === 'string' && userApiKey.trim().length > 10)
    ? userApiKey.trim()
    : process.env.GEMINI_API_KEY

  if (!apiKey && !process.env.OPENROUTER_API_KEY && !process.env.GROQ_API_KEY && !(process.env.CF_API_TOKEN && process.env.CF_ACCOUNT_ID)) {
    await refundRateLimit(uid, 'ANALYZE_CLOTHING').catch((err: any) =>
      logWarn('analyzeClothing', uid, 'refundRateLimit thất bại (không chặn)', { error: err.message })
    )
    throw new HttpsError('internal', 'Dịch vụ AI chưa sẵn sàng. Vui lòng thử lại sau.')
  }

  let analysis: any
  try {
    analysis = await withTimeoutGuard(
      async () => {
        const prompt = buildAnalyzeClothingPrompt()
        let rawText
        try {
          // (v3.1.28) Chuỗi fallback đầy đủ: Gemini (xoay key) →
          // OpenRouter (6 model :free) → Groq → Cloudflare Workers AI.
          // Trước đây chỉ có Gemini → OpenRouter 2 model nên cả 2 chết
          // (log 01/12/2026: Gemini 503 + OpenRouter hết quota) là hết đường.
          const { text } = await callVisionWithFallbacks({
            apiKey: (typeof userApiKey === 'string' && userApiKey.trim().length > 10) ? userApiKey.trim() : undefined,
            useCase: 'analyze_clothing',
            isPremium,
            prompt,
            base64Data,
            mimeType,
          })
          rawText = text
        } catch (visionError: any) {
          logError('analyzeClothing', uid, 'Tất cả tầng phân tích ảnh đều thất bại', {
            error: visionError.message, mimeType, isPremium,
          })
          throw new HttpsError('internal', 'Không thể phân tích ảnh. Vui lòng thử lại.')
        }

        try {
          return tryParseJSON(rawText)
        } catch (_: any) {
          logWarn('analyzeClothing', uid, 'JSON parse lần 1 thất bại, retry strict prompt', {
            rawHead: String(rawText || '').slice(0, 200),
          })
          try {
            // Retry cũng đi qua toàn bộ chuỗi fallback (không chỉ Gemini):
            // lần 1 Gemini 503 thì lần retry vẫn có OpenRouter/Groq/CF.
            const { text: retryText } = await callVisionWithFallbacks({
              apiKey: (typeof userApiKey === 'string' && userApiKey.trim().length > 10) ? userApiKey.trim() : undefined,
              useCase: 'analyze_clothing',
              isPremium,
              prompt: prompt + '\n\nIMPORTANT: Your ENTIRE response must be ONLY the raw JSON object. No markdown, no text before/after.',
              base64Data,
              mimeType,
            })
            return tryParseJSON(retryText)
          } catch (e2: any) {
            // Thử parse lại rawText nếu đã có từ lần 1
            try {
              return tryParseJSON(rawText)
            } catch (_: any) {
              logError('analyzeClothing', uid, 'JSON retry thất bại', { error: e2.message })
              throw new HttpsError('internal', 'AI trả về dữ liệu không hợp lệ. Thử lại hoặc dùng ảnh JPG/PNG.')
            }
          }
        }
      },
      50_000,
      'Phân tích ảnh mất quá nhiều thời gian. Vui lòng thử lại với ảnh nhỏ hơn hoặc kết nối tốt hơn 📸'
    )
    // Phân tích thành công — không cần refund nữa dù có lỗi ở bước format phía dưới
    // (đó là lỗi xử lý kết quả AI thật, không phải "user không nhận được gì").
    rateConsumed = false
  } catch (e: any) {
    if (rateConsumed) {
      await refundRateLimit(uid, 'ANALYZE_CLOTHING').catch((err: any) =>
        logWarn('analyzeClothing', uid, 'refundRateLimit thất bại (không chặn)', { error: err.message })
      )
    }
    if (e.code === 'deadline-exceeded') throw new HttpsError('deadline-exceeded', e.message)
    throw e
  }

  const colorField     = analysis.color
  const colorPrimary   = typeof colorField === 'object'
    ? (colorField?.primary   || 'Không rõ')
    : (colorField            || 'Không rõ')
  const colorSecondary = typeof colorField === 'object'
    ? (colorField?.secondary || null)
    : null

  // Defense-in-depth: dù prompt đã ép enum, AI đôi khi vẫn lệch — validate lại,
  // nếu không khớp danh sách đóng thì tìm giá trị gần nhất thay vì chấp nhận
  // chuỗi tự do (nguồn dao động lớn nhất giữa các lần phân tích).
  function closestFromList(value: any, list: any, fallback: any) {
    if (!value) return fallback
    if (list.includes(value)) return value
    const v = String(value).toLowerCase()
    const match = list.find((item: any) => item.toLowerCase() === v)
      || list.find((item: any) => v.includes(item.toLowerCase()) || item.toLowerCase().includes(v))
    return match || fallback
  }

  function clampScore(n: any, min: any, max: any, fallback: any) {
    const num = Number(n)
    if (!Number.isFinite(num)) return fallback
    return Math.min(max, Math.max(min, Math.round(num)))
  }

  function cleanEnum(value: any, list: any) {
    if (!value || typeof value !== 'string') return null
    const v = value.toLowerCase().trim()
    return list.includes(v) ? v : null
  }

  function cleanText(value: any, maxLen: any) {
    if (!value || typeof value !== 'string') return null
    const t = value.replace(/<[^>]*>/g, '').trim()
    return t ? t.slice(0, maxLen) : null
  }

  function cleanStringArray(value: any, maxItems: any, allowedList: any) {
    if (!Array.isArray(value)) return []
    const out: any[] = []
    for (const v of value) {
      if (typeof v !== 'string') continue
      const t = v.toLowerCase().trim()
      if (allowedList && !allowedList.includes(t)) continue
      if (t && !out.includes(t)) out.push(t)
      if (out.length >= maxItems) break
    }
    return out
  }

  function cleanColourHarmony(value: any) {
    if (!value || typeof value !== 'object') return null
    const primaryColors = cleanStringArray(value.primary_colors, 3, COLORS_LIST.map((c: any) => c.toLowerCase()))
      .map((c: any) => COLORS_LIST.find((full: any) => full.toLowerCase() === c) || c)
    const harmonyType = cleanEnum(value.harmony_type, HARMONY_TYPES)
    if (!primaryColors.length && !harmonyType) return null
    return { primary_colors: primaryColors, harmony_type: harmonyType }
  }

  function roundConfidence(n: any) {
    const num = Number(n)
    if (!Number.isFinite(num)) return 0.85
    const clamped = Math.min(0.95, Math.max(0.5, num))
    return Math.round(clamped * 20) / 20 // bucket theo bước 0.05
  }

  // (v3.1.13) Chuẩn hóa output AI sang từ vựng của form nhập tay
  // (CategoryClothingForm.jsx): AI trả enum tiếng Anh thường ("t-shirt",
  // "regular", "cotton", "solid") nhưng các <select> trong form so sánh
  // đúng chuỗi tiếng Việt ("T-shirt", "Regular", "Cotton", "Trơn") nên
  // 4/5 trường AI điền bị mất lặng, user phải điền lại tay (báo cáo
  // 01/12/2026). Không khớp thì giữ nguyên giá trị thô để ô text ở bước
  // chi tiết vẫn hiện; form sẽ hiện "Chọn..." cho user chọn.
  const FORM_FIT: Record<string, string> = {
    boxy: 'Boxy', regular: 'Regular', relaxed: 'Relaxed', loose: 'Rộng', straight: 'Suông', tapered: 'Ôm dần', slim: 'Slim', oversized: 'Oversized', baggy: 'Baggy',
  }
  const FORM_PATTERN: Record<string, string> = {
    solid: 'Trơn', stripes: 'Sọc', plaid: 'Caro', floral: 'Hoa', geometric: 'Họa tiết', other: 'Khác',
  }
  const FORM_MATERIAL: Record<string, string> = {
    cotton: 'Cotton', linen: 'Linen', denim: 'Jean', wool: 'Len', polyester: 'Polyester',
    nylon: 'Nylon', spandex: 'Thun', silk: 'Silk', satin: 'Satin', velvet: 'Nhung',
    leather: 'Da', suede: 'Da lộn', knit: 'Len', fleece: 'Nỉ', corduroy: 'Nhung tăm',
    chiffon: 'Voan', tweed: 'Tweed', canvas: 'Canvas', mesh: 'Lưới', 'rib-knit': 'Len',
    plastic: 'Nhựa', metal: 'Kim loại', rubber: 'Cao su', acrylic: 'Acrylic', cashmere: 'Cashmere', viscose: 'Viscose',
    // (v3.1.30) AI thỉnh thoảng trả chất liệu tiếng Anh ngoài danh sách (VD: "synthetic") → map về tên tiếng Việt, tránh lưu giá trị lạ.
    synthetic: 'Tổng hợp', rayon: 'Viscose', 'faux leather': 'Da',
    blend: 'Khác', other: 'Khác',
  }
  const FORM_TYPE: Record<string, string> = {
    't-shirt': 'T-shirt', tee: 'T-shirt', 'áo thun': 'T-shirt', polo: 'Polo',
    'áo polo': 'Polo', shirt: 'Sơ mi', 'sơ mi': 'Sơ mi', hoodie: 'Hoodie',
    'áo hoodie': 'Hoodie', sweater: 'Sweater', cardigan: 'Cardigan',
    'tank top': 'Tank top', tank: 'Tank top', croptop: 'Croptop',
    'crop top': 'Croptop', blazer: 'Blazer', 'áo len': 'Áo len',
    'áo ba lỗ': 'Áo ba lỗ', 'áo hai dây': 'Áo hai dây', 'áo yếm': 'Áo yếm',
    'áo trễ vai': 'Áo trễ vai', 'áo peplum': 'Áo peplum', 'áo gile': 'Áo gile',
    jeans: 'Jeans', 'quần jeans': 'Jeans', 'baggy jeans': 'Baggy Jeans',
    jogger: 'Jogger', joggers: 'Jogger', 'quần jogger': 'Jogger',
    shorts: 'Short', short: 'Short', 'quần short': 'Short', trousers: 'Tây',
    'quần tây': 'Tây', 'quần âu': 'Quần âu', 'quần ống rộng': 'Quần ống rộng',
    'quần ống loe': 'Quần ống loe', culottes: 'Quần culottes',
    legging: 'Quần legging', leggings: 'Quần legging', cargo: 'Quần cargo',
    'quần đũi': 'Quần đũi',
    dress: 'Đầm suông', 'đầm': 'Đầm suông', 'đầm suông': 'Đầm suông',
    'đầm body': 'Đầm body', 'đầm maxi': 'Đầm maxi', 'đầm midi': 'Đầm midi',
    'váy liền': 'Váy liền', 'áo dài': 'Áo dài', 'chân váy': 'Chân váy',
    skirt: 'Chân váy', 'váy': 'Chân váy', 'váy chữ a': 'Váy chữ A',
    'váy xòe': 'Váy xòe', 'váy xếp ly': 'Váy xếp ly', 'đầm hai dây': 'Đầm hai dây',
    'đầm xòe': 'Đầm xòe', 'yếm váy': 'Yếm váy',
    'trench coat': 'Trench coat', parka: 'Parka', puffer: 'Puffer',
    'denim jacket': 'Denim jacket', bomber: 'Bomber',
    'áo khoác dạ': 'Áo khoác dạ', 'áo khoác gió': 'Áo khoác gió',
    'áo khoác da': 'Áo khoác da', 'áo khoác len': 'Áo khoác len',
    'áo mưa': 'Áo mưa', 'áo khoác kaki': 'Áo khoác kaki',
    'áo khoác nỉ': 'Áo khoác nỉ',
    'baseball cap': 'Baseball cap', 'bucket hat': 'Bucket hat', beanie: 'Beanie',
    snapback: 'Snapback', fedora: 'Fedora', 'mũ lưỡi trai': 'Mũ lưỡi trai',
    beret: 'Beret', 'mũ rộng vành': 'Mũ rộng vành', 'mũ cói': 'Mũ cói',
    'mũ phớt': 'Mũ phớt',
    // (v3.1.30) Phụ kiện + tóc giả: trước đây không có trong bảng nên AI trả
    // "necklace"/"ring"/"wig" thì form để trống, user luôn phải chọn tay.
    wig: 'Tóc giả', 'tóc giả': 'Tóc giả',
    necklace: 'Dây chuyền', 'dây chuyền': 'Dây chuyền', 'vòng cổ': 'Dây chuyền',
    choker: 'Choker', ring: 'Nhẫn', 'nhẫn': 'Nhẫn',
    bracelet: 'Vòng tay', 'vòng tay': 'Vòng tay',
    earrings: 'Bông tai', earring: 'Bông tai', 'bông tai': 'Bông tai',
    watch: 'Đồng hồ', 'đồng hồ': 'Đồng hồ',
    belt: 'Thắt lưng', 'thắt lưng': 'Thắt lưng', scarf: 'Khăn', 'khăn': 'Khăn',
    sunglasses: 'Kính mát', 'kính mát': 'Kính mát', glasses: 'Kính gọng', 'kính gọng': 'Kính gọng',
    handbag: 'Túi xách', bag: 'Túi xách', 'túi xách': 'Túi xách',
    backpack: 'Balo', 'balo': 'Balo', wallet: 'Ví', 'ví': 'Ví',
    gloves: 'Găng tay', 'găng tay': 'Găng tay', socks: 'Tất', 'tất': 'Tất',
    tie: 'Cà vạt', 'cà vạt': 'Cà vạt', brooch: 'Cài áo', 'cài áo': 'Cài áo',
    'túi đeo chéo': 'Túi đeo chéo', 'crossbody bag': 'Túi đeo chéo',
  }
  function toFormValue(raw: any, map: Record<string, string>) {
    if (!raw || typeof raw !== 'string') return raw || ''
    return map[raw.toLowerCase().trim()] || raw
  }

  // (v3.1.30) Loại phụ kiện chi tiết AI đoán (VD: "Mặt ngôi sao") — chỉ nhận
  // đúng các giá trị trong danh sách của form, không rõ thì null.
  const ACCESSORY_SUB_TYPES = [
    'Mặt ngôi sao', 'Mặt tròn', 'Mặt chữ', 'Mặt đá', 'Dây xích', 'Dây mảnh',
    'Dây da', 'Dây kim loại', 'Dây vải', 'Hạt đá', 'Vòng cứng',
    'Nhẫn trơn', 'Nhẫn mặt đá', 'Nhẫn chữ', 'Nhẫn đôi',
    'Dáng dài', 'Dáng tròn', 'Nụ đinh', 'Kẹp', 'Mặt dây',
    'Da', 'Vải', 'Kim loại', 'Khăn quàng', 'Khăn bandana', 'Khăn lụa',
  ]
  function cleanSubType(raw: any) {
    if (!raw || typeof raw !== 'string') return null
    const hit = ACCESSORY_SUB_TYPES.find((v) => v.toLowerCase() === raw.toLowerCase().trim())
    return hit || null
  }

  logInfo('analyzeClothing', uid, 'Phân tích thành công', {
    mimeType, type: analysis.type, category: analysis.category, isPremium,
  })

  return {
    type:           toFormValue(analysis.type, FORM_TYPE) || 'Không xác định',
    // null nếu AI không nhận ra → giao diện sẽ yêu cầu người dùng chọn, không tự gán "tops".
    category:       normalizeCategory(analysis.category, analysis.type, analysis.custom_type),
    sub_type:       cleanSubType(analysis.sub_type),
    fit:            toFormValue(analysis.fit, FORM_FIT) || 'Regular',
    custom_type:    analysis.custom_type   || null,
    display_name:   analysis.display_name  || analysis.type || 'Không xác định',
    color:          closestFromList(colorPrimary, COLORS_LIST, colorPrimary || 'Không rõ'),
    secondaryColor: colorSecondary ? closestFromList(colorSecondary, COLORS_LIST, colorSecondary) : null,
    pattern:        toFormValue(analysis.pattern, FORM_PATTERN) || 'Trơn',
    material:       FORM_MATERIAL[(analysis.material || '').toLowerCase().trim()]
      || closestFromList(analysis.material, MATERIALS_LIST, analysis.material || 'Không rõ'),
    season_suggestion:  Array.isArray(analysis.season_suggestion)  ? analysis.season_suggestion  : [],
    season_flexibility: analysis.season_flexibility  || null,
    occasion_tags:      Array.isArray(analysis.occasion_tags)       ? analysis.occasion_tags       : [],
    occasion_primary:   analysis.occasion_primary    || null,
    description:        analysis.description         || null,
    versatility_score:  clampScore(analysis.versatility_score, 1, 10, null),
    confidence:         roundConfidence(analysis.confidence),
    // Chi tiết mới — đều đã validate/clamp như colour/material ở trên.
    silhouette:         cleanEnum(analysis.silhouette, SILHOUETTES),
    fabric_weight:      cleanEnum(analysis.fabric_weight, FABRIC_WEIGHTS),
    care_notes:         cleanText(analysis.care_notes, 200),
    colour_harmony:     cleanColourHarmony(analysis.colour_harmony),
    style_tags:         cleanStringArray(analysis.style_tags || analysis.description?.style_tags, 5, STYLE_TAGS_LIST),
  }
}


export default vercelHandler
