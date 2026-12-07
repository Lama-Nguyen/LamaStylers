import { describe, expect, it } from 'vitest'
import { explainFit } from '../../src/lib/explainFit.js'

const item = (over = {}) => ({
  id: over.id || 'x1',
  type: over.type || 'T-shirt',
  category: over.category || 'tops',
  color: over.color || 'Trắng',
  material: over.material || 'Cotton',
  fit: over.fit || 'Regular',
  ...over,
})

const fit = (over = {}) => ({
  total: over.total ?? 70,
  scores: {
    color: over.color ?? 70,
    proportion: over.proportion ?? 70,
    material: over.material ?? 70,
    style: over.style ?? 70,
  },
})

describe('explainFit (v3.1.33)', () => {
  it('màu rối (<=52) → giải thích rõ + gợi ý đổi sang màu trung tính', () => {
    const outfit = { items: [item({ id: 'a', color: 'Đỏ' }), item({ id: 'b', type: 'Quần jeans', category: 'pants', color: 'Xanh lá' }), item({ id: 'c', type: 'Giày sneaker', category: 'footwear', color: 'Tím' })] }
    const r = explainFit(fit({ color: 52, total: 60 }), outfit, [])
    const colorLine = r.lines.find((l) => l.label === 'Màu sắc')
    expect(colorLine).toBeDefined()
    expect(colorLine.text).toMatch(/rối mắt/)
    expect(r.suggestions.join(' ')).toMatch(/trung tính/)
  })

  it('thiếu giày (tỉ lệ <85, không có giày) → giải thích thiếu giày + gợi ý thêm giày', () => {
    const outfit = { items: [item({ id: 'a' }), item({ id: 'b', type: 'Quần jeans', category: 'pants' })] }
    const r = explainFit(fit({ proportion: 70, total: 70 }), outfit, [])
    const propLine = r.lines.find((l) => l.label === 'Tỉ lệ')
    expect(propLine.text).toMatch(/thiếu giày/)
    expect(r.suggestions[0]).toMatch(/giày/)
  })

  it('outfit đã ổn (>=85, không gợi ý sửa) → "không cần sửa gì thêm"', () => {
    const outfit = { items: [item({ id: 'a' }), item({ id: 'b', type: 'Quần jeans', category: 'pants' }), item({ id: 'c', type: 'Giày sneaker', category: 'footwear' })] }
    const r = explainFit(fit({ color: 90, proportion: 90, material: 90, style: 90, total: 90 }), outfit, [])
    expect(r.suggestions).toEqual(['Outfit đã ổn — không cần sửa gì thêm.'])
  })

  it('outfit 78% (chất liệu 70, phong cách 70) vẫn có gợi ý sửa cụ thể', () => {
    const outfit = { items: [item({ id: 'a' }), item({ id: 'b', type: 'Quần jeans', category: 'pants' }), item({ id: 'c', type: 'Giày sneaker', category: 'footwear' })] }
    const r = explainFit(fit({ color: 82, proportion: 90, material: 70, style: 70, total: 78 }), outfit, [])
    expect(r.suggestions.length).toBeGreaterThanOrEqual(1)
    expect(r.suggestions.join(' ')).toMatch(/chất liệu|mùa\/dịp/)
  })

  it('tối đa 2 gợi ý', () => {
    const outfit = { items: [item({ id: 'a', color: 'Đỏ' }), item({ id: 'b', type: 'Quần jeans', category: 'pants', color: 'Xanh lá', material: 'Denim' })] }
    const r = explainFit(fit({ color: 52, proportion: 62, material: 58, style: 55, total: 55 }), outfit, [])
    expect(r.suggestions.length).toBeLessThanOrEqual(2)
    expect(r.lines.length).toBe(4)
  })
})
