// (v3.1.39) Groq làm tầng cứu hộ cho TẠO OUTFIT: khi Gemini + OpenRouter
// hết lượt, chuỗi outfit (generate/edit/HaVy dùng chung FREE_PROVIDERS)
// rơi xuống groq-qwen (qwen3.8-27b → qwen3.6-27b, text-only).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { callGroqOutfit, tryProviderList, ERR_QUOTA } from '../../api/_lib/aiProviderChain.ts'

const OUTFIT_JSON = '[{"routeName":"Test","items":["t1","p1","s1"]}]'

function okJson(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

let calls = []
let savedKey

function installMock(handler) {
  calls = []
  vi.stubGlobal('fetch', async (url, options = {}) => {
    calls.push({ url: String(url), body: JSON.parse(options.body || '{}') })
    return handler()
  })
}

beforeEach(() => {
  savedKey = process.env.GROQ_API_KEY
  process.env.GROQ_API_KEY = 'test-groq-key'
})

afterEach(() => {
  vi.unstubAllGlobals()
  if (savedKey === undefined) delete process.env.GROQ_API_KEY
  else process.env.GROQ_API_KEY = savedKey
})

describe('callGroqOutfit (v3.1.39)', () => {
  it('model 1 trả 429 → thử model 2 và parse được outfit', async () => {
    let n = 0
    installMock(() => {
      n += 1
      if (n === 1) return okJson({ error: { message: 'rate limit' } }, 429)
      return okJson({ choices: [{ message: { content: OUTFIT_JSON } }] })
    })
    const out = await callGroqOutfit('prompt')
    expect(out).toEqual([{ routeName: 'Test', items: ['t1', 'p1', 's1'] }])
    expect(calls).toHaveLength(2)
    expect(calls[0].body.model).toBe('qwen/qwen3.8-27b')
    expect(calls[1].body.model).toBe('qwen/qwen3.6-27b')
  })

  it('cả 2 model đều 429 → lỗi quota_exceeded', async () => {
    installMock(() => okJson({ error: { message: 'rate limit' } }, 429))
    await expect(callGroqOutfit('prompt')).rejects.toMatchObject({ code: ERR_QUOTA })
    expect(calls).toHaveLength(2)
  })

  it('401 → lỗi auth, không thử model 2', async () => {
    installMock(() => okJson({ error: { message: 'invalid key' } }, 401))
    await expect(callGroqOutfit('prompt')).rejects.toMatchObject({ code: 'auth_error' })
    expect(calls).toHaveLength(1)
  })

  it('model 1 trả JSON hỏng → thử model 2', async () => {
    let n = 0
    installMock(() => {
      n += 1
      if (n === 1) return okJson({ choices: [{ message: { content: 'không phải json' } }] })
      return okJson({ choices: [{ message: { content: OUTFIT_JSON } }] })
    })
    const out = await callGroqOutfit('prompt')
    expect(out).toHaveLength(1)
    expect(calls).toHaveLength(2)
  })

  it('không có key → lỗi no_key, không gọi mạng', async () => {
    delete process.env.GROQ_API_KEY
    installMock(() => okJson({ choices: [] }))
    await expect(callGroqOutfit('prompt')).rejects.toMatchObject({ code: 'no_key' })
    expect(calls).toHaveLength(0)
  })
})

describe('tryProviderList — Groq cứu khi Gemini + OpenRouter hết quota', () => {
  it('gemini và openrouter 429 → groq-qwen được thử và thành công', async () => {
    process.env.GEMINI_API_KEY = 'x'
    process.env.OPENROUTER_API_KEY = 'y'
    process.env.GROQ_API_KEY = 'z'
    const quotaError = () => {
      const e = new Error('quota_exceeded')
      e.code = ERR_QUOTA
      return e
    }
    const providers = [
      { name: 'gemini-3.8-flash', envKey: 'GEMINI_API_KEY', call: async () => { throw quotaError() } },
      { name: 'openrouter-gemma', envKey: 'OPENROUTER_API_KEY', call: async () => { throw quotaError() } },
      { name: 'groq-qwen', envKey: 'GROQ_API_KEY', call: async () => [{ items: ['a', 'b'] }] },
    ]
    const result = await tryProviderList(providers, 'prompt')
    expect(result.outfits).toEqual([{ items: ['a', 'b'] }])
    expect(result.providerUsed).toBe('groq-qwen')
    delete process.env.GEMINI_API_KEY
    delete process.env.OPENROUTER_API_KEY
  })
})
