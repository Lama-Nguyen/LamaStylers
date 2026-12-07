// (v3.1.41) Lớp sao trang trí toàn app: vị trí cố định, hợp lệ, dùng
// đúng bảng màu của app (vàng/tím/hồng), không che nội dung (lớp
// pointer-events: none — kiểm tra bằng CSS, không test ở đây).
// (v3.1.45) Màu viết bằng CSS variable để đổi theo theme (bản sáng trắng +
// xanh dương / bản gốc tối tím + vàng) — test chấp nhận cả dạng var().
import { describe, it, expect } from 'vitest'
import { SPARKLES, isValidSparkle } from '../../src/components/decor/Sparkles.jsx'

const PALETTE = ['#D9A441', '#F2C97A', '#A78BFA', '#E85D75', 'var(--gold)', 'var(--gold-light)', 'var(--accent-light)']

describe('Sparkles (v3.1.41)', () => {
  it('có đúng 12 sao, vị trí/delay/duration hợp lệ', () => {
    expect(SPARKLES).toHaveLength(12)
    for (const s of SPARKLES) expect(isValidSparkle(s)).toBe(true)
  })

  it('chỉ dùng màu trong bảng màu của app', () => {
    for (const s of SPARKLES) expect(PALETTE).toContain(s.color)
  })

  it('delay < duration để các sao không nhấp nháy đồng bộ', () => {
    for (const s of SPARKLES) {
      expect(s.delay).toBeLessThan(s.duration)
      expect(s.duration).toBeGreaterThanOrEqual(3)
      expect(s.duration).toBeLessThanOrEqual(6)
    }
  })

  it('không có 2 sao nào trùng vị trí', () => {
    const keys = SPARKLES.map((s) => `${s.top},${s.left}`)
    expect(new Set(keys).size).toBe(SPARKLES.length)
  })

  it('isValidSparkle từ chối dữ liệu sai', () => {
    expect(isValidSparkle(null)).toBe(false)
    expect(isValidSparkle({ top: 120, left: 10, size: 12, delay: 0, duration: 4, color: '#D9A441' })).toBe(false)
    expect(isValidSparkle({ top: 10, left: 10, size: 0, delay: 0, duration: 4, color: '#D9A441' })).toBe(false)
    expect(isValidSparkle({ top: 10, left: 10, size: 12, delay: 0, duration: 4, color: '' })).toBe(false)
  })
})
