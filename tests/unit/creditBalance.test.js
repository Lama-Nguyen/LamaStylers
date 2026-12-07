import { describe, expect, it } from 'vitest'
import { createCreditBalance } from '../../src/services/creditBalance'

describe('credit balance ledger', () => {
  it('returns the correct synchronous result and decrements exactly once', () => {
    const balance = createCreditBalance(2)

    expect(balance.consume()).toBe(true)
    expect(balance.get()).toBe(1)
    expect(balance.consume()).toBe(true)
    expect(balance.get()).toBe(0)
    expect(balance.consume()).toBe(false)
    expect(balance.get()).toBe(0)
  })

  it('supports refunds, reward additions, and authoritative server resets', () => {
    const balance = createCreditBalance(1)

    expect(balance.consume()).toBe(true)
    expect(balance.refund()).toBe(1)
    expect(balance.add(2)).toBe(3)
    expect(balance.set(7)).toBe(7)
    expect(balance.get()).toBe(7)
  })

  it('keeps Premium unlimited through consume, refund, and add', () => {
    const balance = createCreditBalance(Number.POSITIVE_INFINITY)

    expect(balance.consume()).toBe(true)
    expect(balance.get()).toBe(Number.POSITIVE_INFINITY)
    expect(balance.refund()).toBe(Number.POSITIVE_INFINITY)
    expect(balance.add(10)).toBe(Number.POSITIVE_INFINITY)
  })
})
