import { describe, expect, it } from 'vitest'
import { buildDeepAnalysisPrompt } from '../../api/_lib/aiPrompts.ts'

const analysis = {
  display_name: 'Áo thun navy',
  type: 'Áo thun',
  color: 'Xanh navy',
  secondaryColor: 'Trắng',
  material: 'Cotton',
  fit: 'Regular',
  pattern: 'Trơn',
}
const wardrobe = [
  { display_name: 'Quần jeans xanh', type: 'Quần jeans', color: 'Xanh', category: 'pants' },
  { display_name: 'Sneaker trắng', type: 'Sneaker', color: 'Trắng', category: 'footwear' },
]

describe('deepAnalysis: prompt gợi ý outfit từ tủ đồ', () => {
  it('ghi tên + đặc điểm món đang phân tích', () => {
    const p = buildDeepAnalysisPrompt(analysis, wardrobe)
    expect(p).toContain('Áo thun navy')
    expect(p).toContain('Xanh navy')
    expect(p).toContain('Cotton')
  })
  it('liệt kê món trong tủ để AI chỉ gợi ý món user có', () => {
    const p = buildDeepAnalysisPrompt(analysis, wardrobe)
    expect(p).toContain('Quần jeans xanh')
    expect(p).toContain('Sneaker trắng')
    expect(p).toMatch(/ONLY from this list|chỉ.*tủ đồ/i)
  })
  it('ép đúng cấu trúc JSON trả về', () => {
    const p = buildDeepAnalysisPrompt(analysis, wardrobe)
    expect(p).toContain('outfit_ideas')
    expect(p).toContain('color_matches')
    expect(p).toContain('care_tips')
    expect(p).toContain('style_note')
    expect(p).toContain('ONLY valid JSON')
  })
  it('tủ trống thì ghi rõ để AI không bịa món', () => {
    const p = buildDeepAnalysisPrompt(analysis, [])
    expect(p).toContain('tủ đồ đang trống')
  })
  it('thiếu analysis thì vẫn ra prompt hợp lệ', () => {
    const p = buildDeepAnalysisPrompt({}, wardrobe)
    expect(p).toContain('outfit_ideas')
    expect(p).toContain('Quần jeans xanh')
  })
})
