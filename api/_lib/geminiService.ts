import { logInfo } from './logger.js';

const GEMINI_MODELS = {
  // 2.5-pro: chưa có bằng chứng bị ngừng (log 01/12/2026 chỉ cho thấy dòng
  // flash 2.x chết); giữ lại ở đầu chuỗi premium — nếu chết, chuỗi fallback
  // sang flash sẽ cover. Không đặt pro vào chuỗi vision (suy luận chậm).
  PRO_2_5:        'gemini-2.5-pro',
  // 01/12/2026: Google ngừng toàn bộ dòng flash 2.x/1.5 (log Vercel:
  // "no longer available", gợi ý dùng 3.8-flash / 3.5-flash-lite).
  // 3.8-flash GA 02/09/2026, 3.5-flash-lite GA 21/07/2026 — đều hỗ trợ
  // generateContent + image input, đã xác minh qua docs Google.
  FLASH_3_8:      'gemini-3.8-flash',
  FLASH_LITE_3_5: 'gemini-3.5-flash-lite',
}

const M = GEMINI_MODELS

const GEMINI_CONFIGS = {
  analyze_clothing: {
    // (v3.1.10) Thứ tự QUAN TRỌNG: lite TRƯỚC, 3.8-flash sau. Log live
    // 01/12/2026: 3.8-flash timeout 20s + 503 "high demand" trên key free,
    // còn 3.5-flash-lite trả lời trong ~1s. Đặt 3.8 đầu danh sách khiến mọi
    // lần phân tích đốt 15-20s vô ích trước khi tới lite, vượt ngân sách 50s.
    free:    [M.FLASH_LITE_3_5, M.FLASH_3_8],
    // Pro suy luận chậm, không kịp ngân sách vision 20s/lần; timeout lại break cả vòng
    // nên đặt Pro đầu danh sách khiến Premium lỗi gần như 100%.
    premium: [M.FLASH_LITE_3_5, M.FLASH_3_8],
    // (v3.1.10) 500 → 800: JSON phân tích của lite bị cắt dở ở 500 token
    // (log 01/12/2026: parse lần 1 thất bại dù model đã trả lời).
    max_tokens: 800,
    responseJson: true,
  },

  generate_outfit: {
    free:    [M.FLASH_3_8, M.FLASH_LITE_3_5],
    premium: [M.PRO_2_5,  M.FLASH_3_8, M.FLASH_LITE_3_5],
    max_tokens: 1500,
  },

  enhance_clothing: {
    free:    [M.FLASH_3_8, M.FLASH_LITE_3_5],
    premium: [M.FLASH_3_8, M.FLASH_LITE_3_5],
    max_tokens: 300,
  },

  havy_chat: {
    free:    [M.FLASH_3_8, M.FLASH_LITE_3_5],
    premium: [M.FLASH_3_8, M.FLASH_LITE_3_5],
    max_tokens: 1500, // bỏ giới hạn 200 từ (29/11/2026): trước đây 400 token cắt câu trả lời dài
  },

  style_insight: {
    free:    [M.FLASH_3_8, M.FLASH_LITE_3_5],
    premium: [M.FLASH_3_8, M.FLASH_LITE_3_5],
    max_tokens: 800,
    responseJson: true,
  },

  // (v3.1.27) "Phân tích sâu" — tính năng Premium: gợi ý outfit từ chính
  // tủ đồ của user. Chỉ Premium gọi được (handler chặn Free), nên free: []
  // không bao giờ dùng. Thứ tự lite → 3.8 như analyze_clothing (lite trả
  // lời nhanh, 3.8 hay timeout 20s trên key free).
  deep_analysis: {
    free:    [M.FLASH_LITE_3_5, M.FLASH_3_8],
    premium: [M.FLASH_LITE_3_5, M.FLASH_3_8],
    max_tokens: 800,
    responseJson: true,
  },
}

// (v3.1.9) Không gửi temperature/top_p/top_k cho model Gemini 3:
// Google hướng dẫn giữ temperature mặc định 1.0 cho mọi model Gemini 3
// (hạ xuống "may cause looping or degraded performance"); từ 3.6/3.5-lite
// các key này bị deprecated và ignored. Vì vậy GEMINI_CONFIGS không còn
// trường temperature — các call site chỉ gửi maxOutputTokens (+ responseMimeType
// + thinkingConfig khi cần).

// Timeout riêng cho MỖI lần thử model — trước đây không có, nên nếu 1 model
// "treo" (SDK network layer riêng, không phải fetch() trực tiếp nên không
// áp dụng được AbortController như các provider khác trong aiProviderChain.js),
// nó chiếm dụng toàn bộ budget còn lại của vòng lặp thử nhiều model (tối đa
// 4 model liên tiếp cho analyze_clothing, tổng ngoài budget của withTimeoutGuard).
// Promise.race() không hủy được lời gọi SDK đang chạy ngầm nếu thua race
// (không thể tránh khi không chắc SDK version đang dùng có hỗ trợ AbortSignal
// theo interface nào) — nhưng vẫn ngăn đúng vấn đề cốt lõi: model treo không
// còn block toàn bộ vòng lặp, các model tiếp theo vẫn được thử kịp thời.
const PER_MODEL_TIMEOUT_MS = 15_000

// Vision: một ảnh ~1MB thường mất 4-8s với gemini-3.8-flash, ảnh lớn/kém
// mạng có thể tới 15-20s. Timeout MỖI LẦN THỬ là 20s — KHÔNG đặt 45s/lần
// thử: với guard tổng 50s thì một lần thử 45s sẽ nuốt hết budget và lần
// retry strict-prompt không còn chỗ chạy. Thay vào đó, budget 45s áp cho
// TOÀN BỘ giai đoạn vision (lần thử đầu 20s + retry strict-prompt 20s +
// parse), vẫn nằm trong guard 50s và client timeout 60s.
const CLOTHING_VISION_TIMEOUT_MS = 20_000
const VISION_STAGE_BUDGET_MS = 45_000

async function callGeminiVisionWithRetry({ apiKey, useCase, isPremium, prompt, imageData, timeoutMs= CLOTHING_VISION_TIMEOUT_MS, fetchImpl = fetch }: any) {
  const config = (GEMINI_CONFIGS as any)[useCase] ?? GEMINI_CONFIGS.analyze_clothing
  const modelList = isPremium ? config.premium : config.free
  let lastError

  for (const modelName of modelList) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              role: 'user',
              parts: [
                { text: prompt },
                { inlineData: { mimeType: imageData.mimeType, data: imageData.data } },
              ],
            }],
            generationConfig: {
              maxOutputTokens: config.max_tokens,
              ...(config.responseJson ? { responseMimeType: 'application/json' } : {}),
              // Gemini 3: thinking mặc định (medium với 3.8-flash) tính vào
              // maxOutputTokens — với JSON phân tích chỉ 500 token, thinking
              // dễ nuốt hết budget khiến JSON bị cắt/rỗng. Đặt thinkingLevel
              // 'low' cho 3.8-flash. 3.5-flash-lite mặc định 'minimal' nên
              // không cần set. (Trước đây là thinkingBudget: 0 cho 2.5-flash;
              // thinking_budget đã bị thay bằng thinking_level ở Gemini 3.)
              ...(modelName === 'gemini-3.8-flash' ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
            },
          }),
          signal: controller.signal,
        }
      )

      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        const error: any = new Error(payload?.error?.message || `Gemini HTTP ${response.status}`)
        error.status = response.status
        if (response.status === 429) error.code = 'quota_exceeded'
        throw error
      }

      const candidate = payload?.candidates?.[0]
      const text = (candidate?.content?.parts || [])
        .map((part: any) => part.text || '')
        .join('')
        .trim()
      if (!text) {
        const reason = payload?.promptFeedback?.blockReason || candidate?.finishReason || 'empty response'
        throw new Error(`Gemini Vision trả về nội dung rỗng (${reason})`)
      }

      logInfo('gemini', null, `${useCase} (${isPremium ? 'premium' : 'free'}) thành công với ${modelName}`)
      return text
    } catch (error: any) {
      lastError = controller.signal.aborted
        ? Object.assign(new Error(`${modelName}: timeout sau ${timeoutMs}ms`), { code: 'model_timeout' })
        : error
      console.warn(`[Gemini Vision] ${useCase} model ${modelName} thất bại: ${lastError.message}`)

      // Quota/auth/network/timeout áp dụng cho cùng project/key, nên provider
      // fallback bên ngoài sẽ hữu ích hơn việc thử tiếp mọi model Gemini.
      if (
        lastError.code === 'model_timeout' || lastError.name === 'AbortError' ||
        lastError.code === 'quota_exceeded' || lastError.status === 429 ||
        lastError.status === 401 || lastError.status === 403 ||
        lastError instanceof TypeError
      ) break
    } finally {
      clearTimeout(timer)
    }
  }

  throw lastError || new Error('Không có model Gemini Vision khả dụng')
}

function withPerModelTimeout(promise: any, modelName: any) {
  let timer: any
  const timeout = new Promise((_: any, reject: any) => {
    timer = setTimeout(() => reject(Object.assign(
      new Error(`${modelName}: timeout sau ${PER_MODEL_TIMEOUT_MS}ms`),
      { code: 'model_timeout' }
    )), PER_MODEL_TIMEOUT_MS)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * Thử lần lượt từng model trong array (mạnh → yếu).
 * Dừng sớm nếu API key invalid.
 */
async function callGeminiWithRetry(genAI: any, useCase: any, isPremium: any, fn: any) {
  const config    = (GEMINI_CONFIGS as any)[useCase] ?? GEMINI_CONFIGS.havy_chat
  const modelList = isPremium ? config.premium : config.free

  let lastError
  for (const modelName of modelList) {
    try {
      // generationConfig set NGAY LÚC TẠO model — đây là default áp dụng cho mọi
      // generateContent()/startChat() gọi trên model này. Callback (fn) vẫn có thể
      // truyền generationConfig riêng cho từng lệnh gọi cụ thể nếu cần (VD: chat
      // cần override system instruction), giá trị đó sẽ ghi đè default này.
      const generativeModel = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          maxOutputTokens:  config.max_tokens,
          ...(config.responseJson ? { responseMimeType: 'application/json' } : {}),
        },
      })
      const result = await withPerModelTimeout(
        fn(generativeModel, {
          max_tokens:  config.max_tokens,
          model:       modelName,
        }),
        modelName
      )
      // Đổi sang logger chung (logInfo) để log gọi Gemini thành công đi theo
      // đúng format JSON có cấu trúc như phần còn lại của codebase, thay vì
      // console.log thô. userId để null (logger tự ghi 'system') vì hàm này
      // không nhận uid — không đổi signature để tránh phải sửa mọi call site.
      // logInfo không gửi logger (chỉ warn/error mới gửi) nên hành vi không đổi.
      logInfo('gemini', null, `${useCase} (${isPremium ? 'premium' : 'free'}) thành công với ${modelName}`)
      return result
    } catch (e: any) {
      lastError = e
      console.warn(`[Gemini] ${useCase} model ${modelName} thất bại: ${e.message}`)
      // Các model Gemini trong cùng luồng dùng chung một API key. Khi key hết
      // quota hoặc một request đã timeout, thử tiếp model khác chỉ lặp lại cùng
      // lỗi và có thể đẩy Vercel Function vượt giới hạn 10 giây. Fail-fast để
      // caller thử provider khác; phân tích ảnh dùng REST AbortController thật.
      if (
        e.code === 'model_timeout' || e.name === 'AbortError' || e.status === 429 ||
        e.message?.includes('API_KEY_INVALID') || e.message?.includes('RESOURCE_EXHAUSTED') ||
        e.message?.includes('quota') || e.status === 401 || e.status === 403 ||
        e.message?.includes('API key')
      ) {
        break
      }
    }
  }
  throw lastError
}

function cleanGeminiResponse(text: any) {
  return (text || '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/^#+\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export { GEMINI_MODELS, GEMINI_CONFIGS, CLOTHING_VISION_TIMEOUT_MS, VISION_STAGE_BUDGET_MS, PER_MODEL_TIMEOUT_MS, callGeminiVisionWithRetry, callGeminiWithRetry, cleanGeminiResponse };
