// (v3.1.36) Prompt tạo outfit: khi user chọn dịp (có userText) thì số
// lượng outfit phải ghi rõ "exactly 3 outfits" — trước đây không ghi số
// lượng nên AI chỉ trả 1 outfit (kiểm chứng live 02/12).
import { describe, it, expect } from 'vitest'
import { buildGenerateOutfitsPrompt } from '../../api/_lib/aiPrompts.ts'

const ITEMS = [
  { id: 't1', type: 'T-shirt', color: 'Trắng', fit: 'regular', occasion_tags: ['Đi làm'], season_suggestion: ['Hè'] },
  { id: 'p1', type: 'Quần tây', color: 'Đen', fit: 'regular', occasion_tags: ['Đi làm'], season_suggestion: ['Hè'] },
]

describe('buildGenerateOutfitsPrompt — số lượng outfit', () => {
  it('có userText → yêu cầu đúng 3 outfit, mỗi outfit 4–5 món', () => {
    const prompt = buildGenerateOutfitsPrompt(ITEMS, 'Đi làm; Dự tiệc')
    expect(prompt).toContain('Đi làm; Dự tiệc')
    expect(prompt).toContain('exactly 3 outfits')
    expect(prompt).toContain('4-5 items')
  })

  it('không có userText → vẫn "3-5 coordinated outfits"', () => {
    const prompt = buildGenerateOutfitsPrompt(ITEMS)
    expect(prompt).toContain('3-5 coordinated outfits')
    expect(prompt).not.toContain('exactly 3 outfits')
  })
})
