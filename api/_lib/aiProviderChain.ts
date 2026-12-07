import { getGeminiChatText, getOpenRouterChatText } from './havyResponse.js';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { buildEditOutfitPrompt } from './aiPrompts.js';
import { GEMINI_CONFIGS } from './geminiService.js';
import { logError } from './logger.js';


const FREE_PROVIDERS = [
  { name: 'gemini-3.8-flash',    envKey: 'GEMINI_API_KEY',     call: callGemini38Flash      },
  { name: 'gemini-3.5-flash-lite', envKey: 'GEMINI_API_KEY',   call: callGemini35FlashLite  },
  { name: 'mistral-medium-3.5',  envKey: 'XTROUTER_API_KEY',   call: callMistralMedium      },
  { name: 'openrouter-gemma', envKey: 'OPENROUTER_API_KEY', call: callOpenRouterGemma },
  { name: 'openrouter-llama',    envKey: 'OPENROUTER_API_KEY', call: callOpenRouter         },
  { name: 'groq-qwen',           envKey: 'GROQ_API_KEY',       call: callGroqOutfit },
]

const PREMIUM_SERVER_PROVIDERS = [
  { name: 'gemini-2.5-pro',     envKey: 'GEMINI_PRO_API_KEY', call: callGemini25Pro    },
  { name: 'gemini-3.8-flash',   envKey: 'GEMINI_API_KEY',     call: callGemini38Flash  },
  { name: 'mistral-large-3',    envKey: 'XTROUTER_API_KEY',   call: callMistralLarge   },
  { name: 'mistral-medium-3.5', envKey: 'XTROUTER_API_KEY',   call: callMistralMedium  },
]

const ERR_QUOTA    = 'quota_exceeded'
const ERR_ALL_FAIL = 'all_providers_failed'

// Gemini SDK không tự set .code khi hết quota — tự nhận diện qua status/message
// để tryProviderList có thể fail-fast thay vì thử đủ cả 3 model Gemini.
function tagGeminiQuotaError(e: any) {
  const status = e?.status || e?.response?.status
  const msg    = String(e?.message || '')
  if (status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(msg)) {
    e.code = ERR_QUOTA
  }
  return e
}

const MAX_USER_TEXT_CHARS_IN_PROMPT = 500

function buildPrompt({ items, bodyInfo, userText, likedOutfits= [], recentOutfitSummaries = [], preferenceSummary = null }: any) {
  const safeUserText = userText
    ? String(userText).slice(0, MAX_USER_TEXT_CHARS_IN_PROMPT)
    : userText

  const footwearItems = items.filter((i: any) => i.category === 'footwear')
  const clothingItems = items.filter((i: any) => i.category !== 'footwear')

  const formatItem = (i: any) => {
    const parts = [`ID: ${i.id}`, `Loại: ${i.type}`]
    if (i.sub_type) parts.push(`Kiểu: ${i.sub_type}`)
    if (i.name)     parts.push(`Tên: ${i.name}`)
    if (i.color)    parts.push(`Màu: ${i.color}`)
    if (i.pattern)  parts.push(`Họa tiết: ${i.pattern}`)
    if (i.material) parts.push(`Chất liệu: ${i.material}`)
    if (i.fit)      parts.push(`Form: ${i.fit}`)
    return `- ${parts.join(' | ')}`
  }

  const clothingBlock = clothingItems.map(formatItem).join('\n')
  const footwearBlock = footwearItems.length > 0
    ? `\nGIÀY/DÉP (${footwearItems.length} đôi):\n${footwearItems.map(formatItem).join('\n')}\n`
    : ''

  const userTextBlock = safeUserText ? `\nYÊU CẦU THÊM:\n${safeUserText}\n` : ''

  const fewShotBlock = likedOutfits.length > 0
    ? `\nOUTFIT ĐƯỢC USER YÊU THÍCH (học PHONG CÁCH, KHÔNG sao chép y hệt bộ items):\n${
        likedOutfits.slice(0, 3).map((o: any, i: any) =>
          `${i + 1}. "${o.routeName || 'Outfit'}" — ${o.description || ''} [items: ${(o.items || o.itemIds || []).join(', ')}]`
        ).join('\n')
      }\n`
    : ''

  const avoidBlock = recentOutfitSummaries.length > 0
    ? `\nOUTFIT ĐÃ TẠO GẦN ĐÂY (TUYỆT ĐỐI KHÔNG dùng cùng bộ items):\n${
        recentOutfitSummaries.slice(0, 10).map((o: any, i: any) =>
          `${i + 1}. "${o.routeName}": [${(o.items || []).join(', ')}]`
        ).join('\n')
      }\n`
    : ''

  const preferenceBlock = preferenceSummary ? `\n${preferenceSummary}\n` : ''

  const hasMeasurements = bodyInfo && /\d/.test(bodyInfo)
  const measurementInstruction = hasMeasurements
    ? `5. Số đo cơ thể ĐÃ CÓ → PHẢI thêm gợi ý điều chỉnh cụ thể theo cm trong description`
    : `5. Nếu có thể, gợi ý điều chỉnh fit phù hợp với vóc dáng`

  return `Bạn là stylist AI chuyên nghiệp người Việt Nam. Tạo đúng 3 outfit từ tủ đồ dưới đây.

SỐ ĐO CƠ THỂ:
${bodyInfo}
${userTextBlock}${fewShotBlock}${avoidBlock}${preferenceBlock}
QUẦN ÁO (${clothingItems.length} món):
${clothingBlock}
${footwearBlock}
YÊU CẦU BẮT BUỘC:
1. Mỗi outfit: 2-4 món QUẦN ÁO + tối đa 1 đôi GIÀY/DÉP (nếu phù hợp)
2. Tên phong cách ngắn gọn tiếng Việt (VD: "Công sở thanh lịch", "Date night tối giản")
3. Mô tả 1-2 câu, NÊU RÕ lý do phối (màu sắc, tỉ lệ, dịp)
4. 3 outfit phải KHÁC NHAU về phong cách
${measurementInstruction}
6. KHÔNG dùng bộ items nào trùng với "OUTFIT ĐÃ TẠO GẦN ĐÂY"
7. Điểm 0-100 cho: color, proportion, material, style
8. TUYỆT ĐỐI chỉ dùng ID chính xác lấy từ danh sách QUẦN ÁO/GIÀY DÉP ở trên cho "items" — không được tự bịa ID không có trong danh sách

TRẢ VỀ JSON THUẦN (không markdown, không backtick, không text ngoài JSON):
[
  {
    "items": ["itemId1", "itemId2"],
    "routeName": "Tên phong cách",
    "description": "Mô tả + gợi ý điều chỉnh cm nếu có số đo",
    "scores": {"color": 85, "proportion": 80, "material": 75, "style": 88}
  }
]`
}

function buildEnhancePrompt({ type, color, pattern, material, fit }: any) {
  return `Bạn là chuyên gia thời trang. Dựa trên thông tin:
- Loại: ${type}
- Màu: ${color}
- Họa tiết: ${pattern}
- Chất liệu: ${material}
- Form dáng: ${fit}

Hãy bổ sung chi tiết.

TRẢ VỀ JSON THUẦN (không markdown, không backtick):
{
  "highlights": "Điểm nhấn thiết kế",
  "style":      "Phong cách phù hợp",
  "occasion":   "Các dịp phù hợp, nhiều giá trị cách nhau bằng dấu phẩy (VD: Du lịch, Tiệc tối)",
  "season":     "Các mùa phù hợp, nhiều giá trị cách nhau bằng dấu phẩy (VD: Thu, Đông)",
  "tags":       ["tag1", "tag2", "tag3"]
}`
}

function parseJson(rawText: any) {
  const clean = rawText.replace(/```json|```/g, '').trim()
  return JSON.parse(clean)
}

function parseOutfitJson(rawText: any) {
  const parsed = parseJson(rawText)
  if (!Array.isArray(parsed) || parsed.length === 0)
    throw new Error('Response không phải mảng outfit hợp lệ')

  // Validate shape bên trong mỗi outfit — trước đây chỉ check outer array,
  // không check "items" (field DUY NHẤT thực sự bắt buộc — xem
  // lib/outfit/aiOrchestrator.js, chỉ outfit.items được dùng trực tiếp, các
  // field khác chỉ đi qua ...outfit spread không có logic phụ thuộc). Thiếu
  // "items" hoặc "items" sai kiểu (string thay vì array — model yếu trong
  // chuỗi fallback đôi khi trả sai) trước đây lọt qua nguyên xi, gây
  // TypeError xa nguồn gốc ở aiOrchestrator.js's (outfit.items || []).map(...)
  // khi "items" là string truthy (|| [] không kích hoạt).
  const invalidIndex = parsed.findIndex((o: any) => !Array.isArray(o?.items) || o.items.length === 0)
  if (invalidIndex !== -1) {
    throw new Error(`Outfit tại vị trí ${invalidIndex} thiếu "items" hợp lệ (phải là mảng non-empty)`)
  }

  return parsed
}

const GEMINI_OUTPUT_TOKENS = 1500

async function callGemini38Flash(prompt: any) {
  
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '')
  const model = genAI.getGenerativeModel({
    model: 'gemini-3.8-flash',
    generationConfig: { maxOutputTokens: GEMINI_OUTPUT_TOKENS },
  })
  try {
    const result = await model.generateContent(prompt)
    return parseOutfitJson(result.response.text().trim())
  } catch (e: any) { throw tagGeminiQuotaError(e) }
}

async function callGemini35FlashLite(prompt: any) {
  
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '')
  const model = genAI.getGenerativeModel({
    model: 'gemini-3.5-flash-lite',
    generationConfig: { maxOutputTokens: GEMINI_OUTPUT_TOKENS },
  })
  try {
    const result = await model.generateContent(prompt)
    return parseOutfitJson(result.response.text().trim())
  } catch (e: any) { throw tagGeminiQuotaError(e) }
}

async function callGemini25Pro(prompt: any) {
  
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_PRO_API_KEY || '')
  const model = genAI.getGenerativeModel({
    model: 'gemini-2.5-pro',
    generationConfig: { maxOutputTokens: GEMINI_OUTPUT_TOKENS },
  })
  try {
    const result = await model.generateContent(prompt)
    return parseOutfitJson(result.response.text().trim())
  } catch (e: any) { throw tagGeminiQuotaError(e) }
}

async function callWithUserKey(userApiKey: any, prompt: any) {
  
  const genAI = new GoogleGenerativeAI(userApiKey)
  let lastError: any
  for (const modelName of ['gemini-3.8-flash', 'gemini-3.5-flash-lite']) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { maxOutputTokens: GEMINI_OUTPUT_TOKENS },
      })
      const result = await model.generateContent(prompt)
      return parseOutfitJson(result.response.text().trim())
    } catch (e: any) {
      lastError = e
      console.warn(`callWithUserKey ${modelName}: ${e.message}`)
      if (e.message?.includes('API_KEY_INVALID') || e.status === 401) break
    }
  }
  throw lastError || new Error('Key cá nhân thất bại với tất cả models')
}

async function callGeminiRaw(apiKey: any, prompt: any, modelName: any = 'gemini-3.8-flash', generationConfig = { maxOutputTokens: 800 }) {
  
  const genAI = new GoogleGenerativeAI(apiKey)
  const model = genAI.getGenerativeModel({
    model: modelName,
    generationConfig,
  })
  const result = await model.generateContent(prompt)
  return result.response.text().trim()
}


// ── OpenRouter shared fetch + retry ─────────────────────────────────
// Vercel free ~10s: tối đa 2 retry, backoff ngắn, tôn trọng Retry-After.
const OR_MAX_ATTEMPTS = 3          // 1 lần đầu + 2 retry
const OR_BASE_DELAY_MS = 250
const OR_MAX_DELAY_MS  = 1200
const OR_RETRYABLE = new Set([429, 502, 503, 504])

// Timeout riêng cho MỖI lệnh gọi fetch() — trước đây không có, nên khi 1
// provider "treo" (network chậm, không trả lỗi ngay, không phải HTTP error
// rõ ràng để bắt), fetch() phụ thuộc hoàn toàn timeout mặc định của Node
// (có thể 30s+), đủ để 1 provider nuốt hết toàn bộ budget 50s của cả chuỗi
// 6-10 provider tuần tự (FREE_PROVIDERS + PREMIUM_SERVER_PROVIDERS). 12s: đủ
// dài cho phần lớn AI call thành công bình thường trong điều kiện mạng tốt,
// đủ ngắn để withTimeoutGuard tổng vẫn còn cơ hội thử thêm 1-2 provider khác
// trong chuỗi thay vì bị 1 provider treo chiếm hết.
const PER_CALL_TIMEOUT_MS = 12_000

/**
 * fetch() có AbortController riêng — timeout ném ra AbortError, được các nơi
 * gọi xử lý giống lỗi network thông thường (retry nếu còn lượt, next provider
 * nếu hết lượt). clearTimeout ngay khi có kết quả (thành công hoặc lỗi khác)
 * để không giữ timer treo vô ích sau khi promise đã settle.
 */
async function fetchWithTimeout(url: any, options: any = {}, timeoutMs: any = PER_CALL_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function sleep(ms: any) {
  return new Promise((resolve: any) => setTimeout(resolve, ms))
}

function openRouterHeaders() {
  return {
    Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': 'https://lama-stylers.web.app',
    'X-Title': 'Lama Stylers',
  }
}

/**
 * POST OpenRouter với retry cho lỗi tạm thời (429/502/503/504).
 * @returns {Promise<object>} JSON body
 * @throws error với .code = ERR_QUOTA | 'auth_error' | undefined
 */
async function fetchOpenRouter(body: any, { label= 'openrouter', maxAttempts = OR_MAX_ATTEMPTS }: any = {}): Promise<any> {
  if (!process.env.OPENROUTER_API_KEY) {
    const err: any = new Error('OPENROUTER_API_KEY chưa set')
    err.code = 'no_key'
    throw err
  }

  let lastError
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: any
    try {
      response = await fetchWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: openRouterHeaders(),
        body: JSON.stringify(body),
      })
    } catch (netErr: any) {
      // Network / DNS — retry
      lastError = Object.assign(new Error(`${label} network: ${netErr.message}`), { code: 'network' })
      if (attempt < maxAttempts) {
        const delay = Math.min(OR_BASE_DELAY_MS * 2 ** (attempt - 1), OR_MAX_DELAY_MS)
        console.warn(`[OpenRouter] ${label} network fail attempt ${attempt}, retry sau ${delay}ms`)
        await sleep(delay)
        continue
      }
      throw lastError
    }

    if (response.ok) {
      const data = await response.json()
      return data
    }

    const status = response.status
    const errBody = await response.text().catch(() => '')

    // Auth — không retry, không thử model OR khác cùng key
    if (status === 401 || status === 403) {
      const err: any = new Error(`${label} auth ${status}: ${errBody.slice(0, 100)}`)
      err.code = 'auth_error'
      err.status = status
      throw err
    }

    // Quota / rate limit
    if (status === 429) {
      const retryAfterHdr = response.headers.get('retry-after')
      const retryAfterSec = retryAfterHdr ? parseFloat(retryAfterHdr) : NaN
      // Chỉ retry 429 nếu Retry-After ngắn (≤ 1.5s) hoặc không có header (burst)
      const canRetry429 = attempt < maxAttempts && (
        (!Number.isFinite(retryAfterSec) && attempt <= 2) ||
        (Number.isFinite(retryAfterSec) && retryAfterSec <= 1.5)
      )
      if (canRetry429) {
        const delay = Number.isFinite(retryAfterSec)
          ? Math.min(Math.ceil(retryAfterSec * 1000), OR_MAX_DELAY_MS)
          : Math.min(OR_BASE_DELAY_MS * 2 ** (attempt - 1), OR_MAX_DELAY_MS)
        console.warn(`[OpenRouter] ${label} 429 attempt ${attempt}, retry sau ${delay}ms`)
        await sleep(delay)
        continue
      }
      const err: any = new Error(`${label} quota/rate-limit`)
      err.code = ERR_QUOTA
      err.status = 429
      throw err
    }

    // Server tạm thời
    if (OR_RETRYABLE.has(status) && attempt < maxAttempts) {
      const delay = Math.min(OR_BASE_DELAY_MS * 2 ** (attempt - 1), OR_MAX_DELAY_MS)
      console.warn(`[OpenRouter] ${label} HTTP ${status} attempt ${attempt}, retry sau ${delay}ms`)
      await sleep(delay)
      continue
    }

    lastError = Object.assign(
      new Error(`${label} lỗi ${status}: ${errBody.slice(0, 120)}`),
      { status }
    )
    throw lastError
  }
  throw lastError || new Error(`${label} failed after retries`)
}

async function callOpenRouterGemma(prompt: any) {
  const data = await fetchOpenRouter({
    // (v3.1.11) nvidia/llama-3.1-nemotron-nano-vl-1b-v2 đã bị OpenRouter gỡ
    // (400 "is not a valid model ID", log 01/12/2026 14:09). Gemma 4 26B :free
    // vẫn trong catalog free (xác minh 30/11/2026), nhận text + image.
    model: 'google/gemma-4-26b-a4b-it:free',
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 1500,
  }, { label: 'gemma-4-26b' })
  return parseOutfitJson(data?.choices?.[0]?.message?.content || '')
}

async function callOpenRouterContentSafety(_text: any) {
  // (v3.1.11) Model kiểm duyệt nvidia/nemotron-3.5-content-safety đã bị
  // OpenRouter gỡ (404 "no longer available", log 01/12/2026 14:09). Trước
  // đây lỗi gọi đã fail-open (coi là an toàn) nên việc bỏ hẳn lệnh gọi không
  // đổi hành vi thực tế — chỉ hết 1 lần gọi mạng chết + log lỗi mỗi tin nhắn.
  // Hàng rào còn lại: bộ lọc an toàn tích hợp của Gemini (tự chặn nội dung
  // độc hại ở tầng generateContent) + system prompt khóa phạm vi thời trang.
  return { safe: true, skipped: true, categories: [] }
}

async function callOpenRouter(prompt: any) {
  const data = await fetchOpenRouter({
    // (v3.1.9) llama-3.2-11b-vision-instruct:free đã bị OpenRouter gỡ (404
    // từ 01/12/2026). Nemotron 3.5 Super VL :free vẫn trong catalog free
    // (xác minh 30/11/2026), nhận cả text + image, context 1M.
    model: 'nvidia/nemotron-3.5-super-vl:free',
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 1500,
  }, { label: 'nemotron-super-vl' })
  return parseOutfitJson(data?.choices?.[0]?.message?.content || '')
}

async function callXtRouter(prompt: any, model: any) {
  const response = await fetchWithTimeout('https://api.xkiro.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.XTROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 2000,
      temperature: 0.7,
    }),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    if (response.status === 429) throw Object.assign(new Error('quota'), { code: ERR_QUOTA })
    if (response.status === 401 || response.status === 403)
      throw Object.assign(new Error(`XTROUTER_API_KEY không hợp lệ (${response.status})`), { code: 'auth_error' })
    throw new Error(`xkiro ${model} lỗi ${response.status}: ${body.slice(0, 120)}`)
  }
  const data: any = await response.json()
  const text = data?.choices?.[0]?.message?.content || ''
  if (!text) throw new Error(`xkiro ${model}: response rỗng`)
  return parseOutfitJson(text)
}

async function callMistralMedium(prompt: any) { return callXtRouter(prompt, 'mistralai/mistral-medium-3.5') }
async function callMistralLarge(prompt: any)  { return callXtRouter(prompt, 'mistralai/mistral-large-2512') }

// (v3.1.39) Groq làm tầng cứu hộ cho TẠO OUTFIT (cả generate/edit/HaVy
// đều dùng chung FREE_PROVIDERS): khi Gemini + OpenRouter hết lượt,
// Groq qwen (chat completions, text-only) vẫn chạy được. Cloudflare
// llava KHÔNG dùng được ở đây vì nó bắt buộc có ảnh đầu vào.
// Model xoay như chuỗi vision: qwen3.8-27b → qwen3.6-27b; 429 ở model
// 1 không chặn model 2 (quota Groq tính theo model/phút), chỉ lỗi
// auth mới dừng hẳn.
const GROQ_OUTFIT_MODELS = ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b']
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'

async function callGroqOutfit(prompt: any) {
  if (!process.env.GROQ_API_KEY) {
    const err: any = new Error('GROQ_API_KEY chưa set')
    err.code = 'no_key'
    throw err
  }
  let lastError: any
  for (const model of GROQ_OUTFIT_MODELS) {
    try {
      const response = await fetchWithTimeout(GROQ_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 2000,
          temperature: 0.7,
        }),
      })
      if (!response.ok) {
        const body = await response.text().catch(() => '')
        if (response.status === 429) {
          lastError = Object.assign(new Error('quota'), { code: ERR_QUOTA })
          continue
        }
        if (response.status === 401 || response.status === 403) {
          throw Object.assign(new Error(`GROQ_API_KEY không hợp lệ (${response.status})`), { code: 'auth_error' })
        }
        lastError = new Error(`groq ${model} lỗi ${response.status}: ${body.slice(0, 120)}`)
        continue
      }
      const data: any = await response.json()
      const text = data?.choices?.[0]?.message?.content || ''
      if (!text) {
        lastError = new Error(`groq ${model}: response rỗng`)
        continue
      }
      return parseOutfitJson(text)
    } catch (e: any) {
      if (e.code === 'auth_error') throw e
      lastError = e
    }
  }
  throw lastError || new Error('Groq thất bại với tất cả models')
}

async function tryProviderList(providers: any, prompt: any) {
  const attempted = []
  let quotaHit = false
  // Nhiều model cùng chung 1 API key (OpenRouter, hoặc 3 model Gemini free cùng
  // GEMINI_API_KEY): hết quota/auth lỗi ở 1 model → skip nốt các model còn lại
  // cùng key đó, tránh đốt hết ngân sách thời gian thử lại những gì chắc chắn sẽ fail.
  // NGOẠI LỆ (v3.1.35): quota Gemini free tính THEO MODEL nên provider Gemini
  // hết quota không skip các model Gemini khác (xem catch ERR_QUOTA bên dưới).
  const skipEnvKeys = new Set()

  for (const provider of providers) {
    if (!process.env[provider.envKey]) {
      attempted.push({ provider: provider.name, status: 'skipped_no_key' })
      continue
    }
    if (skipEnvKeys.has(provider.envKey)) {
      attempted.push({ provider: provider.name, status: 'skipped_quota' })
      continue
    }
    try {
      const outfits = await provider.call(prompt)
      attempted.push({ provider: provider.name, status: 'success' })
      return { outfits, providerUsed: provider.name, attempted, quotaHit }
    } catch (e: any) {
      console.error(`Provider ${provider.name} thất bại:`, e.message)
      if (e.code === ERR_QUOTA) {
        quotaHit = true
        // (v3.1.35) Gemini free quota tính THEO MODEL (20 request/ngày cho
        // mỗi model — log 02/12: 3.8-flash hết nhưng lite có pool riêng),
        // nên hết quota ở 1 model Gemini KHÔNG được skip các model Gemini
        // khác dùng chung key. Chỉ skip cùng key khi quota tính theo tài
        // khoản (OpenRouter 50/ngày — hết ở 1 model thì các model khác
        // cùng tài khoản cũng hết) hoặc lỗi auth.
        if (!provider.name.startsWith('gemini-')) {
          skipEnvKeys.add(provider.envKey)
        }
      }
      if (e.code === 'auth_error' && provider.envKey === 'OPENROUTER_API_KEY') {
        skipEnvKeys.add(provider.envKey)
      }
      logError('aiProviderChain', null, `Provider ${provider.name} lỗi`, { provider: provider.name, error: e.message })
      attempted.push({ provider: provider.name, status: 'failed', error: e.message, code: e.code })
    }
  }
  return { outfits: null, providerUsed: null, attempted, quotaHit }
}

async function runOutfitProviderChain({ isPremium, userApiKey, items, bodyInfo, userText, likedOutfits= [], recentOutfitSummaries = [], preferenceSummary = null }: any) {
  if (userText) {
    const safety = await callOpenRouterContentSafety(userText)
    if (!safety.safe) {
      const err: any = new Error('Yêu cầu chứa nội dung không phù hợp')
      err.code = 'content_unsafe'
      err.categories = safety.categories
      throw err
    }
  }

  const prompt      = buildPrompt({ items, bodyInfo, userText, likedOutfits, recentOutfitSummaries, preferenceSummary })
  const allAttempts = []
  let anyQuotaHit   = false

  if (isPremium) {
    if (userApiKey) {
      try {
        const outfits = await callWithUserKey(userApiKey, prompt)
        allAttempts.push({ provider: 'user-key:gemini', status: 'success' })
        return { outfits, providerUsed: 'user-key:gemini', tier: 'user_key', attempted: allAttempts }
      } catch (e: any) {
        console.error('Key cá nhân user thất bại:', e.message)
        allAttempts.push({ provider: 'user-key:gemini', status: 'failed', error: e.message })
      }
    }
    const premiumResult = await tryProviderList(PREMIUM_SERVER_PROVIDERS, prompt)
    allAttempts.push(...premiumResult.attempted)
    if (premiumResult.quotaHit) anyQuotaHit = true
    if (premiumResult.outfits)
      return { outfits: premiumResult.outfits, providerUsed: premiumResult.providerUsed, tier: 'premium', attempted: allAttempts }

    const freeResult = await tryProviderList(FREE_PROVIDERS, prompt)
    allAttempts.push(...freeResult.attempted)
    if (freeResult.quotaHit) anyQuotaHit = true
    if (freeResult.outfits)
      return { outfits: freeResult.outfits, providerUsed: freeResult.providerUsed, tier: 'free_fallback', attempted: allAttempts }

    const errCode = anyQuotaHit ? ERR_QUOTA : ERR_ALL_FAIL
    const err: any = new Error(errCode)
    err.code = errCode; err.attempted = allAttempts
    throw err
  }

  const freeResult = await tryProviderList(FREE_PROVIDERS, prompt)
  allAttempts.push(...freeResult.attempted)
  if (freeResult.outfits)
    return { outfits: freeResult.outfits, providerUsed: freeResult.providerUsed, tier: 'free', attempted: allAttempts }

  const errCode = freeResult.quotaHit ? ERR_QUOTA : ERR_ALL_FAIL
  const err: any = new Error(errCode)
  err.code = errCode; err.attempted = allAttempts
  throw err
}

async function runEditOutfitProviderChain({ isPremium, userApiKey, currentOutfit, lockedItems, candidateItems, styleShift, preferenceSummary }: any) {
  if (styleShift) {
    const safety = await callOpenRouterContentSafety(styleShift)
    if (!safety.safe) {
      const err: any = new Error('Yêu cầu chứa nội dung không phù hợp')
      err.code = 'content_unsafe'; err.categories = safety.categories
      throw err
    }
  }

  
  const prompt = buildEditOutfitPrompt({ currentOutfit, lockedItems, candidateItems, styleShift, preferenceSummary })
  const allAttempts = []
  let anyQuotaHit = false

  if (isPremium) {
    if (userApiKey) {
      try {
        const outfits = await callWithUserKey(userApiKey, prompt)
        allAttempts.push({ provider: 'user-key:gemini', status: 'success' })
        return { outfit: outfits?.[0] || null, providerUsed: 'user-key:gemini', attempted: allAttempts }
      } catch (e: any) {
        console.error('Edit outfit — key cá nhân user thất bại:', e.message)
        allAttempts.push({ provider: 'user-key:gemini', status: 'failed', error: e.message })
      }
    }
    const premiumResult = await tryProviderList(PREMIUM_SERVER_PROVIDERS, prompt)
    allAttempts.push(...premiumResult.attempted)
    if (premiumResult.quotaHit) anyQuotaHit = true
    if (premiumResult.outfits)
      return { outfit: premiumResult.outfits[0] || null, providerUsed: premiumResult.providerUsed, attempted: allAttempts }

    const freeResult = await tryProviderList(FREE_PROVIDERS, prompt)
    allAttempts.push(...freeResult.attempted)
    if (freeResult.quotaHit) anyQuotaHit = true
    if (freeResult.outfits)
      return { outfit: freeResult.outfits[0] || null, providerUsed: freeResult.providerUsed, attempted: allAttempts }

    const errCode = anyQuotaHit ? ERR_QUOTA : ERR_ALL_FAIL
    const err: any = new Error(errCode); err.code = errCode; err.attempted = allAttempts
    throw err
  }

  const freeResult = await tryProviderList(FREE_PROVIDERS, prompt)
  allAttempts.push(...freeResult.attempted)
  if (freeResult.outfits)
    return { outfit: freeResult.outfits[0] || null, providerUsed: freeResult.providerUsed, attempted: allAttempts }

  const errCode = freeResult.quotaHit ? ERR_QUOTA : ERR_ALL_FAIL
  const err: any = new Error(errCode); err.code = errCode; err.attempted = allAttempts
  throw err
}

async function runHavyProviderChain({ systemPrompt, history= [], userMessage, userApiKey }: any) {
  const safety = await callOpenRouterContentSafety(userMessage)
  if (!safety.safe) {
    const err: any = new Error('Câu hỏi chứa nội dung không phù hợp')
    err.code = 'content_unsafe'; err.categories = safety.categories
    throw err
  }

  const contents = [
    ...history.filter((m: any) => m.role !== 'system').slice(-10).map((m: any) => ({
      role:  m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: userMessage }] },
  ]

  const callGeminiHavyModel = async (modelName: any, apiKey: any) => {
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { maxOutputTokens: 900 },
        }),
      }
    )
    if (!res.ok) {
      if (res.status === 429) throw Object.assign(new Error('Gemini quota exceeded'), { code: 'gemini_quota' })
      if (res.status === 400 || res.status === 403)
        throw Object.assign(new Error(`Gemini ${modelName} auth lỗi ${res.status}`), { code: 'auth_error' })
      throw new Error(`Gemini ${modelName} lỗi ${res.status}`)
    }
    const data = await res.json()
    return getGeminiChatText(data)
  }

  const attempted = []

  // Key riêng của user (BYOK) thử trước, y hệt pattern runOutfitProviderChain —
  // trước đây havySuggestOutfit.js tự làm việc này bằng callGeminiWithRetry,
  // giờ gộp vào đây để chỉ còn 1 đường vào cho toàn bộ logic AI của Hạ Vy.
  if (userApiKey) {
    // (v3.1.11) lite trước: 3.8-flash hay 503/quá tải trên key free
    // (log 01/12/2026 14:09), lite trả lời nhanh và ổn định hơn cho chat.
    for (const modelName of ['gemini-3.5-flash-lite', 'gemini-3.8-flash']) {
      try {
        const raw = await callGeminiHavyModel(modelName, userApiKey)
        attempted.push({ provider: `user-key:${modelName}`, status: 'success' })
        return { raw, providerUsed: `user-key:${modelName}`, attempted }
      } catch (e: any) {
        console.warn(`Havy user-key ${modelName} thất bại:`, e.message)
        attempted.push({ provider: `user-key:${modelName}`, status: 'failed', error: e.message, code: e.code })
        if (e.code === 'auth_error') break
      }
    }
  }

  const makeGeminiHavy = (modelName: any) => ({
    name: modelName, envKey: 'GEMINI_API_KEY',
    call: () => callGeminiHavyModel(modelName, process.env.GEMINI_API_KEY),
  })

  const providers = [
    makeGeminiHavy('gemini-3.5-flash-lite'),
    makeGeminiHavy('gemini-3.8-flash'),
    {
      name: 'openrouter-gemma', envKey: 'OPENROUTER_API_KEY',
      call: async () => {
        const d = await fetchOpenRouter({
          // (v3.1.11) llama-3.1-nemotron-nano-vl-1b-v2 đã bị gỡ (400 "is not
          // a valid model ID", log 01/12/2026 14:09). Gemma 4 26B :free thay thế.
          model: 'google/gemma-4-26b-a4b-it:free',
          messages: [
            { role: 'system', content: systemPrompt },
            ...history.filter((m: any) => m.role !== 'system').slice(-10).map((m: any) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content,
            })),
            { role: 'user', content: userMessage },
          ],
          max_tokens: 900,
        }, { label: 'havy-gemma' })
        return getOpenRouterChatText(d)
      },
    },
    {
      name: 'openrouter-llama', envKey: 'OPENROUTER_API_KEY',
      call: async () => {
        const d = await fetchOpenRouter({
          model: 'nvidia/nemotron-3.5-super-vl:free',
          messages: [
            { role: 'system', content: systemPrompt },
            ...history.filter((m: any) => m.role !== 'system').slice(-10).map((m: any) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content,
            })),
            { role: 'user', content: userMessage },
          ],
          max_tokens: 900,
        }, { label: 'havy-nemotron-super-vl' })
        return getOpenRouterChatText(d)
      },
    },
  ]

  let skipOpenRouter = false
  for (const p of providers) {
    if (!process.env[p.envKey]) {
      attempted.push({ provider: p.name, status: 'skipped_no_key' })
      continue
    }
    if (skipOpenRouter && p.envKey === 'OPENROUTER_API_KEY') {
      attempted.push({ provider: p.name, status: 'skipped_or_quota' })
      continue
    }
    try {
      const raw = await p.call()
      attempted.push({ provider: p.name, status: 'success' })
      return { raw, providerUsed: p.name, attempted }
    } catch (e: any) {
      console.error(`Havy provider ${p.name} thất bại:`, e.message)
      if ((e.code === ERR_QUOTA || e.code === 'auth_error') && p.envKey === 'OPENROUTER_API_KEY') {
        skipOpenRouter = true
      }
      attempted.push({ provider: p.name, status: 'failed', error: e.message, code: e.code })
    }
  }

  const err: any = new Error(ERR_ALL_FAIL)
  err.code = ERR_ALL_FAIL; err.attempted = attempted
  throw err
}

// (v3.1.16) Gemma trả text thô cho enhance — KHÔNG dùng callOpenRouterGemma
// (hàm đó parse kết quả thành mảng outfit JSON, enhance cần object thường).
async function callOpenRouterGemmaText(prompt: any) {
  const data = await fetchOpenRouter({
    model: 'google/gemma-4-26b-a4b-it:free',
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 800,
  }, { label: 'gemma-4-26b-text' })
  const text = data?.choices?.[0]?.message?.content || ''
  if (!text.trim()) throw new Error('OpenRouter trả về nội dung rỗng')
  return text
}

async function runEnhanceProviderChain({ type, color, pattern, material, fit, userApiKey }: any) {
  const prompt = buildEnhancePrompt({ type, color, pattern, material, fit })
  const enhanceConfig = {
    maxOutputTokens: GEMINI_CONFIGS.enhance_clothing.max_tokens,
  }
  const attempted: any[] = []
  // (v3.1.16) Trước đây enhance chỉ thử duy nhất gemini-3.8-flash (hay 503
  // "high demand" trên key free) nên "Phân tích Chi tiết" thất bại thường
  // xuyên dù phân tích nhanh vẫn chạy tốt. Giờ thử cùng thứ tự 3 nấc như
  // chain phân tích nhanh: lite (nhanh, ít 503) → 3.8-flash → Gemma free.
  const geminiModels = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
  if (userApiKey) {
    for (const model of geminiModels) {
      try {
        const raw = await callGeminiRaw(userApiKey, prompt, model, enhanceConfig)
        return { raw, providerUsed: `user-key-${model}` }
      } catch (e: any) {
        console.error(`Enhance: user key ${model} thất bại:`, e.message)
        attempted.push({ provider: `user-key-${model}`, status: 'failed', error: e.message })
      }
    }
  }
  if (process.env.GEMINI_API_KEY) {
    for (const model of geminiModels) {
      try {
        const raw = await callGeminiRaw(process.env.GEMINI_API_KEY, prompt, model, enhanceConfig)
        return { raw, providerUsed: model === 'gemini-3.5-flash-lite' ? 'gemini-lite' : 'gemini-flash' }
      } catch (e: any) {
        console.error(`Enhance: server key ${model} thất bại:`, e.message)
        attempted.push({ provider: model, status: 'failed', error: e.message })
      }
    }
  }
  if (process.env.OPENROUTER_API_KEY) {
    try {
      const raw = await callOpenRouterGemmaText(prompt)
      return { raw, providerUsed: 'openrouter-gemma' }
    } catch (e: any) {
      console.error('Enhance: openrouter-gemma thất bại:', e.message)
      attempted.push({ provider: 'openrouter-gemma', status: 'failed', error: e.message })
    }
  }
  const err: any = new Error(ERR_ALL_FAIL)
  err.code = ERR_ALL_FAIL; err.attempted = attempted
  throw err
}

export { runOutfitProviderChain, runEditOutfitProviderChain, runHavyProviderChain, runEnhanceProviderChain, callOpenRouterContentSafety, fetchOpenRouter, buildPrompt, parseJson, parseOutfitJson, ERR_QUOTA, ERR_ALL_FAIL, tryProviderList, callGroqOutfit };
