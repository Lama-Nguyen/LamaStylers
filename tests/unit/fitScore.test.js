import { describe, expect, it } from 'vitest'
import { getOutfitFit } from '../../src/lib/fitScore.js'

const item = (id, patch = {}) => ({
  id,
  color: 'Đen',
  category: 'tops',
  season: 'Thu, Đông',
  occasion: 'Dạo phố',
  fit: 'Regular',
  material: 'Cotton',
  ...patch,
})

describe('getOutfitFit', () => {
  it('ưu tiên điểm AI đã lưu khi có scores', () => {
    const fit = getOutfitFit({ scores: { color: 85, proportion: 80, material: 75, style: 88 } }, [])
    expect(fit.total).toBe(82)
    expect(fit.scores.color).toBe(85)
    expect(fit.scores.style).toBe(88)
  })

  it('outfit đủ món, màu trung tính → điểm cao, không 0%', () => {
    const wardrobe = [
      item('a', { color: 'Trắng', category: 'tops' }),
      item('b', { color: 'Đen', category: 'pants' }),
      item('c', { color: 'Be', category: 'footwear', material: 'Da' }),
    ]
    const fit = getOutfitFit({ items: ['a', 'b', 'c'], season: 'Thu', occasion: 'Dạo phố' }, wardrobe)
    expect(fit.total).toBeGreaterThan(70)
    expect(fit.scores.color).toBe(90) // chỉ màu trung tính
    expect(fit.scores.proportion).toBeGreaterThanOrEqual(90) // đủ trên + dưới + giày
  })

  it('nhiều nhóm màu khác nhau → điểm màu thấp', () => {
    const wardrobe = [
      item('a', { color: 'Đỏ', category: 'tops' }),
      item('b', { color: 'Xanh lá', category: 'pants' }),
      item('c', { color: 'Tím', category: 'footwear' }),
      item('d', { color: 'Xanh dương', category: 'accessories' }),
    ]
    const fit = getOutfitFit({ items: ['a', 'b', 'c', 'd'] }, wardrobe)
    expect(fit.scores.color).toBe(52)
    expect(fit.total).toBeGreaterThan(0)
  })

  it('không map được món nào → điểm trung tính 70, không 0%', () => {
    const fit = getOutfitFit({ items: ['missing-1', 'missing-2'] }, [])
    expect(fit.total).toBe(70)
  })

  it('outfit rỗng → điểm trung tính 70', () => {
    const fit = getOutfitFit({ items: [] }, [])
    expect(fit.total).toBe(70)
  })

  it('mùa/dịp khớp với món đồ → điểm phong cách cao; lệch → thấp', () => {
    const wardrobe = [item('a', { season: 'Hè', occasion: 'Đi biển' })]
    const match = getOutfitFit({ items: ['a'], season: 'Hè', occasion: 'Đi biển' }, wardrobe)
    const mismatch = getOutfitFit({ items: ['a'], season: 'Đông', occasion: 'Công sở' }, wardrobe)
    expect(match.scores.style).toBe(88)
    expect(mismatch.scores.style).toBe(55)
  })
})
