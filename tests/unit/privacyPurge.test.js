import { describe, expect, it } from 'vitest'
import { shouldPurge, INACTIVITY_DAYS } from '../../src/services/privacyPurge.js'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-01T12:00:00+07:00')

describe('privacyPurge: tự dọn khi lâu không dùng', () => {
  it('mới dùng hôm qua thì không dọn', () => {
    expect(shouldPurge(NOW - 1 * DAY, NOW)).toBe(false)
  })
  it('đúng 90 ngày thì chưa dọn (chỉ dọn khi QUÁ 90 ngày)', () => {
    expect(shouldPurge(NOW - INACTIVITY_DAYS * DAY, NOW)).toBe(false)
  })
  it('91 ngày thì dọn', () => {
    expect(shouldPurge(NOW - 91 * DAY, NOW)).toBe(true)
  })
  it('1 năm không dùng thì dọn', () => {
    expect(shouldPurge(NOW - 365 * DAY, NOW)).toBe(true)
  })
  it('chưa từng ghi dấu (null) thì không dọn', () => {
    expect(shouldPurge(null, NOW)).toBe(false)
    expect(shouldPurge(undefined, NOW)).toBe(false)
  })
  it('dấu thời gian ở tương lai thì không dọn', () => {
    expect(shouldPurge(NOW + 1 * DAY, NOW)).toBe(false)
  })
  it('ngưỡng tuỳ chỉnh vẫn đúng', () => {
    expect(shouldPurge(NOW - 31 * DAY, NOW, 30)).toBe(true)
    expect(shouldPurge(NOW - 29 * DAY, NOW, 30)).toBe(false)
  })
})
