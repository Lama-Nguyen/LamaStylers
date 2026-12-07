import { describe, expect, it } from 'vitest'
import { buildGiftCodeProfilePatch } from '../../src/services/giftCodeReceipt'

describe('buildGiftCodeProfilePatch', () => {
  it('uses the committed server receipt to update a stale profile after timed redemption', () => {
    const expiryMs = Date.UTC(2026, 11, 27, 16, 59, 59, 999)
    const patch = buildGiftCodeProfilePatch({
      success: true,
      isPremium: true,
      premiumExpiryMs: expiryMs,
      creditsTotal: 102,
    })

    expect(patch.isPremium).toBe(true)
    expect(patch.credits).toBe(102)
    expect(patch.premiumSource).toBe('gift_code')
    expect(new Date(patch.premiumExpiry).getTime()).toBe(expiryMs)
    expect(new Date(patch.premium_expiry).getTime()).toBe(expiryMs)
  })

  it('keeps lifetime entitlement with no expiry and accepts a valid zero balance', () => {
    const patch = buildGiftCodeProfilePatch({
      success: true,
      isPremium: true,
      premiumExpiryMs: null,
      creditsTotal: 0,
    })

    expect(patch.isPremium).toBe(true)
    expect(patch.credits).toBe(0)
    expect(patch.premiumExpiry).toBeNull()
  })

  it('rejects a failed, non-premium, or malformed receipt', () => {
    expect(buildGiftCodeProfilePatch({ success: false, isPremium: true, premiumExpiryMs: null })).toBeNull()
    expect(buildGiftCodeProfilePatch({ success: true, isPremium: false, premiumExpiryMs: null })).toBeNull()
    expect(buildGiftCodeProfilePatch({ success: true, isPremium: true, premiumExpiryMs: 'tomorrow' })).toBeNull()
  })
})
