import { describe, expect, it } from 'vitest'
import { buildWardrobeContext, retrieveRelevantItems, serializeForPrompt } from '../../src/services/ragService'

describe('wardrobe grounding for Hạ Vy', () => {
  const wardrobe = [
    {
      id: 'coat-1', name: 'Áo khoác Mây', type: 'Áo khoác', color: 'Nâu',
      notes: 'Linen, hợp đi làm', tags: ['công sở', 'nhẹ'],
    },
    { id: 'tee-2', name: 'Áo thun trắng', type: 'Áo thun', color: 'Trắng' },
  ]

  it('retrieves an item from real wardrobe using its name', () => {
    const matches = retrieveRelevantItems('Áo khoác Mây', wardrobe)
    expect(matches[0].id).toBe('coat-1')
  })

  it('serializes IDs, names, notes, and tags for the model', () => {
    const text = serializeForPrompt(wardrobe, wardrobe.length)
    expect(text).toContain('ID: coat-1')
    expect(text).toContain('Tên: Áo khoác Mây')
    expect(text).toContain('ghi chú Linen, hợp đi làm')
    expect(text).toContain('nhãn công sở, nhẹ')
  })

  it('distinguishes a genuinely empty wardrobe from a failed wardrobe read', () => {
    const empty = buildWardrobeContext([], { total: 0 })
    const unavailable = buildWardrobeContext([], { unavailable: true })
    expect(empty).toContain('tủ đồ đang trống')
    expect(unavailable).toContain('KHÔNG THỂ TRUY XUẤT')
    expect(unavailable).not.toContain('tủ đồ đang trống')
  })
})
