import { describe, expect, test } from 'vitest'

import {  isQuotaAllowed, isQuotaExceeded, quotaRemaining  } from '../../api/_lib/havyQuotaPolicy.ts'

describe('Havy chat quota policy', () => {
  test('null limit allows any usage for Premium', () => {
    expect(isQuotaAllowed(0, null)).toBe(true)
    expect(isQuotaAllowed(100_000, null)).toBe(true)
    expect(isQuotaExceeded(100_000, null)).toBe(false)
    expect(quotaRemaining(100_000, null)).toBeNull()
  })

  test('finite limit continues to cap Free usage', () => {
    expect(isQuotaAllowed(14, 15)).toBe(true)
    expect(isQuotaAllowed(15, 15)).toBe(false)
    expect(isQuotaExceeded(15, 15)).toBe(true)
    expect(quotaRemaining(14, 15)).toBe(1)
    expect(quotaRemaining(16, 15)).toBe(0)
  })
})
