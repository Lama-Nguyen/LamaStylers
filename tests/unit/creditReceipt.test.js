import { describe, it, expect } from 'vitest'
import { applyCreditsTotalToProfile } from '../../src/services/creditReceipt'

describe('applyCreditsTotalToProfile', () => {
  it('creates a profile containing the authoritative balance when the current profile is null', () => {
    expect(applyCreditsTotalToProfile(null, 2)).toEqual({ credits: 2 })
  })

  it('updates only the balance while preserving other profile fields', () => {
    const current = { uid: 'test-user', isPremium: false, credits: 0 }
    expect(applyCreditsTotalToProfile(current, 8)).toEqual({
      uid: 'test-user',
      isPremium: false,
      credits: 8,
    })
  })

  it('leaves the profile unchanged for an invalid balance', () => {
    const current = { credits: 0 }
    expect(applyCreditsTotalToProfile(current, Number.NaN)).toBe(current)
  })
})
