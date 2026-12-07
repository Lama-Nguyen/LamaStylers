import { describe, it, expect } from 'vitest'
import { selectItems } from '../../api/_lib/outfit/itemSelector.ts'

// (v3.1.16) Mùa/dịp lưu nhiều giá trị nối dấu phẩy ("Thu, Đông") — bộ lọc
// ngữ cảnh phải khớp được từng giá trị đơn lẻ trong chuỗi.
describe('itemSelector — mùa/dịp nhiều giá trị', () => {
  const coldItems = Array.from({ length: 5 }, (_, i) => ({
    id: `hoodie-${i}`, category: 'tops', type: 'Hoodie', color: 'Đen', season: 'Thu, Đông',
  }))
  const hotItems = Array.from({ length: 5 }, (_, i) => ({
    id: `tee-${i}`, category: 'tops', type: 'T-shirt', color: 'Trắng', season: 'Hè',
  }))

  it('trời lạnh → giữ đồ "Thu, Đông", loại đồ chỉ "Hè"', () => {
    const { selected, contextFallback } = selectItems([...coldItems, ...hotItems], 'trời lạnh mặc gì', [])
    expect(contextFallback).toBe(false)
    expect(selected.map(i => i.id).sort()).toEqual(coldItems.map(i => i.id).sort())
  })

  it('đi tiệc → giữ đồ dịp "Du lịch, Tiệc tối"', () => {
    const items = [
      { id: 'kaki-1', category: 'pants', type: 'Quần kaki', color: 'Be', occasion: 'Du lịch, Tiệc tối' },
      { id: 'kaki-2', category: 'pants', type: 'Quần kaki', color: 'Be', occasion: 'Du lịch, Tiệc tối' },
      { id: 'kaki-3', category: 'pants', type: 'Quần kaki', color: 'Be', occasion: 'Du lịch, Tiệc tối' },
      { id: 'kaki-4', category: 'pants', type: 'Quần kaki', color: 'Be', occasion: 'Du lịch, Tiệc tối' },
      { id: 'short-1', category: 'pants', type: 'Quần short', color: 'Xanh', occasion: 'Ở nhà' },
    ]
    const { selected, contextFallback } = selectItems(items, 'đi tiệc tối', [])
    expect(contextFallback).toBe(false)
    expect(selected.map(i => i.id).sort()).toEqual(['kaki-1', 'kaki-2', 'kaki-3', 'kaki-4'])
  })
})
