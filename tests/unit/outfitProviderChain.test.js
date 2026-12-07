// (v3.1.35) tryProviderList: hết quota ở 1 model Gemini KHÔNG được skip
// các model Gemini khác (quota free tính theo model, 20/ngày/mô hình),
// nhưng hết quota OpenRouter thì skip các model OpenRouter còn lại (quota
// 50/ngày tính theo tài khoản).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { tryProviderList, ERR_QUOTA } from '../../api/_lib/aiProviderChain.ts'

function quotaError() {
  const e = new Error('quota_exceeded')
  e.code = ERR_QUOTA
  return e
}

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-gemini-key'
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key'
})

afterEach(() => {
  delete process.env.GEMINI_API_KEY
  delete process.env.OPENROUTER_API_KEY
})

describe('tryProviderList — skip cùng key khi hết quota', () => {
  it('Gemini 3.8-flash hết quota → vẫn thử gemini-3.5-flash-lite cùng key', async () => {
    const calls = []
    const providers = [
      { name: 'gemini-3.8-flash', envKey: 'GEMINI_API_KEY', call: async () => { calls.push('3.8-flash'); throw quotaError() } },
      { name: 'gemini-3.5-flash-lite', envKey: 'GEMINI_API_KEY', call: async () => { calls.push('lite'); return [{ items: ['a', 'b'] }] } },
    ]
    const result = await tryProviderList(providers, 'prompt')
    expect(calls).toEqual(['3.8-flash', 'lite'])
    expect(result.outfits).toEqual([{ items: ['a', 'b'] }])
    expect(result.providerUsed).toBe('gemini-3.5-flash-lite')
  })

  it('OpenRouter gemma hết quota → skip openrouter-llama cùng key (quota theo tài khoản)', async () => {
    const calls = []
    const providers = [
      { name: 'openrouter-gemma', envKey: 'OPENROUTER_API_KEY', call: async () => { calls.push('gemma'); throw quotaError() } },
      { name: 'openrouter-llama', envKey: 'OPENROUTER_API_KEY', call: async () => { calls.push('llama'); return [{ items: ['a'] }] } },
    ]
    const result = await tryProviderList(providers, 'prompt')
    expect(calls).toEqual(['gemma'])
    expect(result.outfits).toBeNull()
    expect(result.quotaHit).toBe(true)
    expect(result.attempted.find((a) => a.provider === 'openrouter-llama')?.status).toBe('skipped_quota')
  })

  it('provider không có key thì bỏ qua, không chặn các provider sau', async () => {
    delete process.env.OPENROUTER_API_KEY
    const calls = []
    const providers = [
      { name: 'openrouter-gemma', envKey: 'OPENROUTER_API_KEY', call: async () => { calls.push('gemma'); return [] } },
      { name: 'gemini-3.5-flash-lite', envKey: 'GEMINI_API_KEY', call: async () => { calls.push('lite'); return [{ items: ['a'] }] } },
    ]
    const result = await tryProviderList(providers, 'prompt')
    expect(calls).toEqual(['lite'])
    expect(result.providerUsed).toBe('gemini-3.5-flash-lite')
  })
})
