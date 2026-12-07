import { describe, expect, test, vi, afterEach } from 'vitest'

import { isPremiumPurchaseEnabled } from '../../src/lib/premiumVisibility.js'

afterEach(() => {
  vi.unstubAllEnvs()
  delete globalThis.window
})

describe('isPremiumPurchaseEnabled — luồng mua Premium tạm ẩn trên deploy công khai', () => {
  test('mặc định (không env, không window): ẩn', () => {
    expect(isPremiumPurchaseEnabled()).toBe(false)
  })

  test('VITE_ENABLE_PREMIUM_PURCHASE=true: hiện', () => {
    vi.stubEnv('VITE_ENABLE_PREMIUM_PURCHASE', 'true')
    expect(isPremiumPurchaseEnabled()).toBe(true)
  })

  test('VITE_ENABLE_PREMIUM_PURCHASE=false: ẩn', () => {
    vi.stubEnv('VITE_ENABLE_PREMIUM_PURCHASE', 'false')
    expect(isPremiumPurchaseEnabled()).toBe(false)
  })

  test('localhost: hiện (test giao diện nội bộ)', () => {
    globalThis.window = { location: { hostname: 'localhost' } }
    expect(isPremiumPurchaseEnabled()).toBe(true)
  })

  test('127.0.0.1: hiện', () => {
    globalThis.window = { location: { hostname: '127.0.0.1' } }
    expect(isPremiumPurchaseEnabled()).toBe(true)
  })

  test('domain Vercel công khai: ẩn', () => {
    globalThis.window = { location: { hostname: 'lama-stylers.vercel.app' } }
    expect(isPremiumPurchaseEnabled()).toBe(false)
  })

  test('env true thắng cả domain công khai', () => {
    vi.stubEnv('VITE_ENABLE_PREMIUM_PURCHASE', 'true')
    globalThis.window = { location: { hostname: 'lama-stylers.vercel.app' } }
    expect(isPremiumPurchaseEnabled()).toBe(true)
  })
})
