import { afterEach, describe, expect, it, vi } from 'vitest'
import { isOnboardingDone, markOnboardingDone } from '../../src/services/onboardingStorage'

const storage = new Map()

describe('onboarding storage', () => {
  afterEach(() => {
    storage.clear()
    vi.unstubAllGlobals()
  })

  it('reads both per-user and legacy completion flags', () => {
    vi.stubGlobal('localStorage', {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    })

    expect(isOnboardingDone('user-1')).toBe(false)
    markOnboardingDone('user-1')
    expect(isOnboardingDone('user-1')).toBe(true)
    expect(isOnboardingDone('user-2')).toBe(true)
  })
})
