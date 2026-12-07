// visionFallback — chuỗi fallback cho phân tích ảnh (v3.1.28).
//
// Bối cảnh: 01/12/2026 "Phân tích Nhanh" lỗi 500 vì Gemini 503 "high
// demand" + OpenRouter hết quota ("analyze-vision quota/rate-limit").
// Lúc đó chuỗi chỉ có 2 tầng (Gemini → OpenRouter 2 model) nên cả 2 chết
// là hết đường. Chuỗi mới thêm càng nhiều tầng miễn phí càng tốt — mỗi
// tầng là một nhà cung cấp khác nhau với quota riêng, thiếu key thì bỏ qua.
//
// Thứ tự thử (dừng ngay khi có text):
//  1. Gemini — callGeminiVisionWithRetry (lite → 3.8-flash; key: user key,
//     rồi GEMINI_API_KEY, rồi GEMINI_API_KEY_2 nếu có — xoay key vì quota
//     tính theo key/project).
//  2. OpenRouter — 6 model :free có vision (cùng 1 key; lưu ý: OpenRouter
//     free giới hạn 50 request/ngày Ở CẤP TÀI KHOẢN — hết 50 thì cả 6
//     model đều 429, nên tầng này chỉ cứu được khi lỗi là giới hạn
//     theo từng model, không cứu được khi đã hết quota ngày).
//  3. Groq — qwen/qwen3.8-27b rồi qwen/qwen3.6-27b (free tier, không cần
//     thẻ; Llama-4-Scout đã bị Groq ngừng từ 17/07/2026 nên KHÔNG dùng).
//  4. Cloudflare Workers AI — @cf/llava-hf/llava-1.5-7b-hf (free tier
//     10.000 neurons/ngày, không cần thẻ; model 7B cũ, yếu hơn các tầng
//     trên — chỉ là phao cuối).
//
// KHÔNG thêm Hugging Face Inference Providers: từ 16/11/2026 tài khoản
// free HF không còn credit inference (cần mua credit hoặc PRO $9/tháng).
//
// Mỗi lần thử có timeout riêng (Gemini 20s, OpenRouter 12s, Groq/CF
// 15s); caller vẫn giữ guard tổng 50s nên chuỗi dài không treo request.
// Lỗi mỗi tầng chỉ log rồi thử tiếp; tất cả lỗi → throw lỗi cuối cùng.

import { callGeminiVisionWithRetry } from './geminiService.js';
import { fetchOpenRouter } from './aiProviderChain.js';
import { logInfo, logWarn } from './logger.js';

// (v3.1.28) Model :free có vision trên OpenRouter, xác minh 01/12/2026
// (openrouter.ai/models + các nguồn độc lập): nemotron-3.5-super-vl,
// gemma-4 26b/31b, nemotron-3-nano-omni, particle-1, và router
// openrouter/free (tự chọn 1 model free hỗ trợ ảnh). Thứ tự: model mạnh
// trước, router cuối cùng (router chọn ngẫu nhiên nên chất lượng không ổn
// định bằng model cố định).
export const OPENROUTER_VISION_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'particle-ai/particle-1:free',
  'openrouter/free',
]

// Groq: Llama-4-Scout/Maverick đã ngừng (17/07/2026). Model vision hiện
// tại của Groq là dòng Qwen: qwen3.8-27b (mới nhất, multimodal) rồi
// qwen3.6-27b (preview, dự phòng). Nếu Groq đổi model nữa thì chỉ cần
// sửa list này — lỗi 404 model sẽ tự rơi sang tầng tiếp theo.
export const GROQ_VISION_MODELS = ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b']
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'

export const CLOUDFLARE_VISION_MODEL = '@cf/llava-hf/llava-1.5-7b-hf'

function withTimeout(promise: any, ms: number, label: string) {
  let timer: any
  const timeout = new Promise((_: any, reject: any) => {
    timer = setTimeout(() => reject(new Error(`${label}: timeout sau ${ms}ms`)), ms)
  })
  return Promise.race([Promise.resolve(promise).finally(() => clearTimeout(timer)), timeout])
}

function openAiVisionMessages(prompt: any, base64Data: any, mimeType: any) {
  return [{
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Data}` } },
      { type: 'text', text: prompt },
    ],
  }]
}

function extractOpenAiText(data: any) {
  const text = data?.choices?.[0]?.message?.content
  if (typeof text === 'string' && text.trim()) return text.trim()
  if (Array.isArray(text)) return text.map((p: any) => p?.text || '').join('').trim()
  return ''
}

async function callOpenRouterVision(prompt: any, base64Data: any, mimeType: any, maxTokens = 800) {
  let lastError: any
  for (const model of OPENROUTER_VISION_MODELS) {
    try {
      // maxAttempts: 1 — 429 retry trong cùng model ít khi cứu được (quota
      // ngày đã hết thì retry cũng 429); model tiếp theo mới là retry thật.
      const data: any = await fetchOpenRouter({
        model,
        messages: openAiVisionMessages(prompt, base64Data, mimeType),
        max_tokens: maxTokens,
      }, { label: 'analyze-vision', maxAttempts: 1 })
      const text = extractOpenAiText(data)
      if (!text) throw new Error('OpenRouter Vision trả về nội dung rỗng')
      return text
    } catch (e: any) {
      lastError = e
      console.warn(`[OpenRouter Vision] model ${model} thất bại: ${e.message}`)
    }
  }
  throw lastError || new Error('OpenRouter Vision thất bại với tất cả models')
}

async function callGroqVision(prompt: any, base64Data: any, mimeType: any, maxTokens = 800, fetchImpl: any = fetch) {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) throw Object.assign(new Error('GROQ_API_KEY chưa set'), { code: 'no_key' })
  let lastError: any
  for (const model of GROQ_VISION_MODELS) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)
    try {
      const response = await fetchImpl(GROQ_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: openAiVisionMessages(prompt, base64Data, mimeType),
          max_tokens: maxTokens,
        }),
        signal: controller.signal,
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        const err: any = new Error(payload?.error?.message || `Groq HTTP ${response.status}`)
        err.status = response.status
        throw err
      }
      const text = extractOpenAiText(payload)
      if (!text) throw new Error('Groq Vision trả về nội dung rỗng')
      return text
    } catch (e: any) {
      lastError = controller.signal.aborted
        ? Object.assign(new Error(`${model}: timeout sau 15000ms`), { code: 'model_timeout' })
        : e
      console.warn(`[Groq Vision] model ${model} thất bại: ${lastError.message}`)
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastError || new Error('Groq Vision thất bại với tất cả models')
}

async function callCloudflareVision(prompt: any, base64Data: any, mimeType: any, maxTokens = 800, fetchImpl: any = fetch) {
  const token = process.env.CF_API_TOKEN
  const accountId = process.env.CF_ACCOUNT_ID
  if (!token || !accountId) {
    throw Object.assign(new Error('CF_API_TOKEN/CF_ACCOUNT_ID chưa set'), { code: 'no_key' })
  }
  const bytes = Array.from(Buffer.from(base64Data, 'base64'))
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${encodeURIComponent(CLOUDFLARE_VISION_MODEL)}`
  const response: any = await withTimeout(fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ image: bytes, prompt, max_tokens: maxTokens }),
  }), 15_000, 'Cloudflare Vision')
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.success === false) {
    const msg = payload?.errors?.[0]?.message || payload?.error || `Cloudflare HTTP ${response.status}`
    throw new Error(`Cloudflare Vision thất bại: ${msg}`)
  }
  const text = typeof payload?.result?.response === 'string' ? payload.result.response.trim() : ''
  if (!text) throw new Error('Cloudflare Vision trả về nội dung rỗng')
  return text
}

// Chuỗi fallback đầy đủ cho phân tích ảnh. apiKey: key Gemini của user
// (nếu có) — key server GEMINI_API_KEY / GEMINI_API_KEY_2 tự xoay trong
// tầng Gemini. Trả { text, provider } của tầng đầu tiên thành công.
export async function callVisionWithFallbacks({ prompt, base64Data, mimeType, apiKey, useCase, isPremium, maxTokens = 800, fetchImpl = fetch }: any) {
  const attempts: Array<{ name: string, run: () => Promise<string> }> = []

  // Tầng 1 — Gemini (xoay key: user → server → server key 2).
  const geminiKeys = [apiKey, process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2]
    .filter((k: any) => typeof k === 'string' && k.trim().length > 10)
    .filter((k: any, i: number, arr: any[]) => arr.indexOf(k) === i)
  for (const key of geminiKeys) {
    attempts.push({
      name: 'gemini',
      run: () => callGeminiVisionWithRetry({ apiKey: key, useCase, isPremium, prompt, imageData: { data: base64Data, mimeType }, fetchImpl }),
    })
  }

  // Tầng 2 — OpenRouter (6 model :free).
  if (process.env.OPENROUTER_API_KEY) {
    attempts.push({
      name: 'openrouter',
      run: () => callOpenRouterVision(prompt, base64Data, mimeType, maxTokens),
    })
  }

  // Tầng 3 — Groq.
  if (process.env.GROQ_API_KEY) {
    attempts.push({
      name: 'groq',
      run: () => callGroqVision(prompt, base64Data, mimeType, maxTokens, fetchImpl),
    })
  }

  // Tầng 4 — Cloudflare Workers AI.
  if (process.env.CF_API_TOKEN && process.env.CF_ACCOUNT_ID) {
    attempts.push({
      name: 'cloudflare',
      run: () => callCloudflareVision(prompt, base64Data, mimeType, maxTokens, fetchImpl),
    })
  }

  let lastError: any = null
  for (const attempt of attempts) {
    try {
      const text = await attempt.run()
      logInfo('vision', null, `Phân tích ảnh thành công với ${attempt.name}`)
      return { text, provider: attempt.name }
    } catch (e: any) {
      lastError = e
      logWarn('vision', null, `Tầng ${attempt.name} thất bại, thử tầng tiếp theo`, { error: e.message })
    }
  }
  throw lastError || new Error('Không có provider phân tích ảnh khả dụng (thiếu API key)')
}
