import { describe, expect, it } from 'vitest'

import {  callGeminiVisionWithRetry  } from '../../api/_lib/geminiService.ts'

describe('Gemini clothing vision timeout handling', () => {
  it('aborts the actual HTTP request on timeout and does not cascade through sibling models', async () => {
    let calls = 0
    let capturedSignal
    const fetchImpl = (_url, options) => {
      calls += 1
      capturedSignal = options.signal
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => {
          const error = new Error('aborted')
          error.name = 'AbortError'
          reject(error)
        }, { once: true })
      })
    }

    await expect(callGeminiVisionWithRetry({
      apiKey: 'test-only-key',
      useCase: 'analyze_clothing',
      isPremium: false,
      prompt: 'test prompt',
      imageData: { data: 'AAAA', mimeType: 'image/png' },
      timeoutMs: 5,
      fetchImpl,
    })).rejects.toMatchObject({ code: 'model_timeout' })

    expect(calls).toBe(1)
    expect(capturedSignal.aborted).toBe(true)
  })

  it('stops trying sibling models after a shared Gemini project reaches quota', async () => {
    let calls = 0
    const fetchImpl = async () => {
      calls += 1
      return {
        ok: false,
        status: 429,
        json: async () => ({ error: { message: 'RESOURCE_EXHAUSTED quota' } }),
      }
    }

    await expect(callGeminiVisionWithRetry({
      apiKey: 'test-only-key',
      useCase: 'analyze_clothing',
      isPremium: false,
      prompt: 'test prompt',
      imageData: { data: 'AAAA', mimeType: 'image/jpeg' },
      fetchImpl,
    })).rejects.toMatchObject({ status: 429, code: 'quota_exceeded' })

    expect(calls).toBe(1)
  })
})
