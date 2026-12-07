import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { callVisionWithFallbacks, OPENROUTER_VISION_MODELS, GROQ_VISION_MODELS } from '../../api/_lib/visionFallback.ts'

const JSON_TEXT = '{"type":"T-shirt","color":"Xanh duong"}'
const BASE64 = Buffer.from('fake-image-bytes').toString('base64')

const ENV_KEYS = ['OPENROUTER_API_KEY', 'GROQ_API_KEY', 'CF_API_TOKEN', 'CF_ACCOUNT_ID', 'GEMINI_API_KEY', 'GEMINI_API_KEY_2']
let savedEnv = {}
let calls = []

function okJson(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function installMock({ gemini = 'fail429', openrouter = 'fail429', groq = 'ok', cloudflare = 'ok' } = {}) {
  calls = []
  vi.stubGlobal('fetch', async (url, _options = {}) => {
    calls.push(String(url))
    const u = String(url)
    if (u.includes('generativelanguage.googleapis.com')) {
      if (gemini === 'ok') return okJson({ candidates: [{ content: { parts: [{ text: JSON_TEXT }] } }] })
      if (gemini === 'fail503') return okJson({ error: { message: 'high demand' } }, 503)
      return okJson({ error: { message: 'quota exceeded' } }, 429)
    }
    if (u.includes('openrouter.ai')) {
      if (openrouter === 'ok') return okJson({ choices: [{ message: { content: JSON_TEXT } }] })
      return okJson({ error: { message: 'quota/rate-limit' } }, 429)
    }
    if (u.includes('api.groq.com')) {
      if (groq === 'ok') return okJson({ choices: [{ message: { content: JSON_TEXT } }] })
      return okJson({ error: { message: 'model not found' } }, 404)
    }
    if (u.includes('api.cloudflare.com')) {
      if (cloudflare === 'ok') return okJson({ success: true, result: { response: JSON_TEXT } })
      return okJson({ success: false, errors: [{ message: 'boom' }] }, 500)
    }
    throw new Error(`unexpected fetch: ${u}`)
  })
}

beforeEach(() => {
  savedEnv = {}
  for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k] }
})
afterEach(() => {
  vi.unstubAllGlobals()
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
})

describe('visionFallback: danh sách model', () => {
  it('OpenRouter có đủ 6 model :free có vision (kể cả model mới)', () => {
    expect(OPENROUTER_VISION_MODELS).toContain('google/gemma-4-31b-it:free')
    expect(OPENROUTER_VISION_MODELS).toContain('nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free')
    expect(OPENROUTER_VISION_MODELS).toContain('particle-ai/particle-1:free')
    expect(OPENROUTER_VISION_MODELS).toContain('openrouter/free')
    expect(OPENROUTER_VISION_MODELS.length).toBe(6)
  })
  it('Groq KHÔNG dùng Llama-4-Scout (đã ngừng 17/07/2026)', () => {
    expect(GROQ_VISION_MODELS.join(' ')).not.toContain('llama-4-scout')
    expect(GROQ_VISION_MODELS[0]).toBe('qwen/qwen3.8-27b')
  })
})

describe('visionFallback: chuỗi fallback', () => {
  const base = { prompt: 'describe', base64Data: BASE64, mimeType: 'image/png', useCase: 'analyze_clothing', isPremium: false }

  it('Gemini ok thì dừng ngay, không gọi tầng sau', async () => {
    process.env.GEMINI_API_KEY = 'server-key-valid-length'
    process.env.OPENROUTER_API_KEY = 'or-key'
    installMock({ gemini: 'ok' })
    const res = await callVisionWithFallbacks(base)
    expect(res).toEqual({ text: JSON_TEXT, provider: 'gemini' })
    expect(calls.some((u) => u.includes('openrouter'))).toBe(false)
  })

  it('Gemini 503 + OpenRouter 429 → Groq cứu được', async () => {
    process.env.GEMINI_API_KEY = 'server-key-valid-length'
    process.env.OPENROUTER_API_KEY = 'or-key'
    process.env.GROQ_API_KEY = 'groq-key'
    installMock({ gemini: 'fail503', openrouter: 'fail429', groq: 'ok' })
    const res = await callVisionWithFallbacks(base)
    expect(res.provider).toBe('groq')
    expect(res.text).toBe(JSON_TEXT)
    expect(calls.filter((u) => u.includes('openrouter')).length).toBe(6)
  })

  it('Gemini + OpenRouter + Groq chết → Cloudflare là phao cuối', async () => {
    process.env.GEMINI_API_KEY = 'server-key-valid-length'
    process.env.OPENROUTER_API_KEY = 'or-key'
    process.env.GROQ_API_KEY = 'groq-key'
    process.env.CF_API_TOKEN = 'cf-token'
    process.env.CF_ACCOUNT_ID = 'cf-account-123'
    installMock({ gemini: 'fail429', openrouter: 'fail429', groq: 'fail404', cloudflare: 'ok' })
    const res = await callVisionWithFallbacks(base)
    expect(res.provider).toBe('cloudflare')
    expect(calls.some((u) => u.includes('cf-account-123'))).toBe(true)
  })

  it('thiếu key Groq/CF thì bỏ qua 2 tầng đó, không crash', async () => {
    process.env.GEMINI_API_KEY = 'server-key-valid-length'
    process.env.OPENROUTER_API_KEY = 'or-key'
    installMock({ gemini: 'fail429', openrouter: 'fail429' })
    await expect(callVisionWithFallbacks(base)).rejects.toThrow()
    expect(calls.some((u) => u.includes('groq') || u.includes('cloudflare'))).toBe(false)
  })

  it('không có key nào thì báo rõ thiếu provider', async () => {
    installMock({})
    await expect(callVisionWithFallbacks(base)).rejects.toThrow('Không có provider phân tích ảnh khả dụng')
    expect(calls.length).toBe(0)
  })

  it('xoay key Gemini: key user + key server 429 → key 2 cứu được', async () => {
    process.env.GEMINI_API_KEY = 'server-key-one-valid'
    process.env.GEMINI_API_KEY_2 = 'server-key-two-valid'
    installMock({ gemini: 'fail429' })
    // mock trả 429 cho mọi key trừ key 2: cài lại fetch riêng cho test này
    vi.stubGlobal('fetch', async (url) => {
      calls.push(String(url))
      if (String(url).includes('server-key-two-valid')) {
        return okJson({ candidates: [{ content: { parts: [{ text: JSON_TEXT }] } }] })
      }
      return okJson({ error: { message: 'quota exceeded' } }, 429)
    })
    const res = await callVisionWithFallbacks({ ...base, apiKey: 'user-key-valid-length' })
    expect(res.provider).toBe('gemini')
    expect(calls.some((u) => u.includes('server-key-two-valid'))).toBe(true)
  })
})
