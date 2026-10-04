'use strict'

const { logInfo } = require('./logger')

const GEMINI_MODELS = {
  PRO_2_5:        'gemini-2.5-pro',
  FLASH_2_5:      'gemini-2.5-flash',
  FLASH_2_0:      'gemini-2.0-flash',
  FLASH_1_5:      'gemini-1.5-flash',
  FLASH_LITE_2_0: 'gemini-2.0-flash-lite',
}

const M = GEMINI_MODELS

const GEMINI_CONFIGS = {
  analyze_clothing: {
    free:    [M.FLASH_2_5, M.FLASH_2_0, M.FLASH_1_5, M.FLASH_LITE_2_0],
    premium: [M.PRO_2_5,  M.FLASH_2_5, M.FLASH_2_0, M.FLASH_1_5],
    max_tokens: 500,
    temperature: 0.1,
    responseJson: true,
  },

  generate_outfit: {
    free:    [M.FLASH_2_5, M.FLASH_2_0, M.FLASH_1_5],
    premium: [M.PRO_2_5,  M.FLASH_2_5, M.FLASH_2_0, M.FLASH_1_5],
    max_tokens: 1500,
    temperature: 0.7,
  },

  enhance_clothing: {
    free:    [M.FLASH_2_0, M.FLASH_1_5],
    premium: [M.FLASH_2_5, M.FLASH_2_0, M.FLASH_1_5],
    max_tokens: 300,
    temperature: 0.4,
  },

  havy_chat: {
    free:    [M.FLASH_2_0, M.FLASH_1_5, M.FLASH_LITE_2_0],
    premium: [M.FLASH_2_5, M.FLASH_2_0, M.FLASH_1_5],
    max_tokens: 400,
    temperature: 0.8,
  },

  style_insight: {
    free:    [M.FLASH_2_0, M.FLASH_1_5],
    premium: [M.FLASH_2_5, M.FLASH_2_0, M.FLASH_1_5],
    max_tokens: 800,
    temperature: 0.6,
    responseJson: true,
  },
}

// Timeout riêng cho MỖI lần thử model — trước đây không có, nên nếu 1 model
// "treo" (SDK network layer riêng, không phải fetch() trực tiếp nên không
// áp dụng được AbortController như các provider khác trong aiProviderChain.js),
// nó chiếm dụng toàn bộ budget còn lại của vòng lặp thử nhiều model (tối đa
// 4 model liên tiếp cho analyze_clothing, tổng ngoài budget của withTimeoutGuard).
// Promise.race() không hủy được lời gọi SDK đang chạy ngầm nếu thua race
// (không thể tránh khi không chắc SDK version đang dùng có hỗ trợ AbortSignal
// theo interface nào) — nhưng vẫn ngăn đúng vấn đề cốt lõi: model treo không
// còn block toàn bộ vòng lặp, các model tiếp theo vẫn được thử kịp thời.
const PER_MODEL_TIMEOUT_MS = 4_000

function withPerModelTimeout(promise, modelName) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(Object.assign(
        new Error(`${modelName}: timeout sau ${PER_MODEL_TIMEOUT_MS}ms`),
        { code: 'model_timeout' }
      )), PER_MODEL_TIMEOUT_MS)
    ),
  ])
}

/**
 * Thử lần lượt từng model trong array (mạnh → yếu).
 * Dừng sớm nếu API key invalid.
 */
async function callGeminiWithRetry(genAI, useCase, isPremium, fn) {
  const config    = GEMINI_CONFIGS[useCase] ?? GEMINI_CONFIGS.havy_chat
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
          temperature:      config.temperature,
          maxOutputTokens:  config.max_tokens,
          ...(config.responseJson ? { responseMimeType: 'application/json' } : {}),
        },
      })
      const result = await withPerModelTimeout(
        fn(generativeModel, {
          max_tokens:  config.max_tokens,
          temperature: config.temperature,
          model:       modelName,
        }),
        modelName
      )
      // Đổi sang logger chung (logInfo) để log gọi Gemini thành công đi theo
      // đúng format JSON có cấu trúc như phần còn lại của codebase, thay vì
      // console.log thô. userId để null (logger tự ghi 'system') vì hàm này
      // không nhận uid — không đổi signature để tránh phải sửa mọi call site.
      // logInfo không gửi Sentry (chỉ warn/error mới gửi) nên hành vi không đổi.
      logInfo('gemini', null, `${useCase} (${isPremium ? 'premium' : 'free'}) thành công với ${modelName}`)
      return result
    } catch (e) {
      lastError = e
      console.warn(`[Gemini] ${useCase} model ${modelName} thất bại: ${e.message}`)
      if (e.message?.includes('API_KEY_INVALID') || e.status === 401 || e.message?.includes('API key')) {
        break
      }
    }
  }
  throw lastError
}

function cleanGeminiResponse(text) {
  return (text || '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/^#+\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

module.exports = {
  GEMINI_MODELS,
  GEMINI_CONFIGS,
  callGeminiWithRetry,
  cleanGeminiResponse,
}
