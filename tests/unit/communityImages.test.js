// (v3.1.40) Fallback ảnh bài cộng đồng: outfit cũ/mồ côi (item_images
// rỗng) vẫn hiện được ảnh từ tủ đồ tác giả, thay vì chỉ còn emoji 👗.
import { describe, it, expect } from 'vitest'
import { resolvePostImages, normalizeText } from '../../api/_lib/communityImages.ts'

const WARDROBE = [
  { id: 'w1', type: 'Hoodie', category: 'tops', image_url: 'https://img/hoodie.jpg' },
  { id: 'w2', type: 'Tây', category: 'pants', image_url: 'https://img/tay.jpg' },
  { id: 'w3', type: 'mask', category: 'accessories', image_url: 'https://img/mask.jpg' },
  { id: 'w4', type: 'Beanie', category: 'headwear', image_url: 'https://img/beanie.jpg' },
  { id: 'w5', type: 'T-shirt', category: 'tops', image_url: 'https://img/tshirt.jpg' },
  { id: 'w6', type: 'Sweater', category: 'tops', image_url: 'https://img/sweater.jpg' },
]

describe('resolvePostImages (v3.1.40)', () => {
  it('ưu tiên item_images đã lưu, tối đa 4 ảnh', () => {
    const out = resolvePostImages({
      storedImages: ['a', 'b', 'c', 'd', 'e'],
      outfitItemIds: ['w1'],
      postItems: [{ keyword: 'Hoodie', category: 'Áo' }],
      wardrobeItems: WARDROBE,
    })
    expect(out).toEqual(['a', 'b', 'c', 'd'])
  })

  it('map outfit.items (ID) → ảnh tủ đồ khi item_images rỗng', () => {
    const out = resolvePostImages({
      storedImages: [],
      outfitItemIds: ['w1', 'w2', 'missing-id'],
      postItems: [],
      wardrobeItems: WARDROBE,
    })
    expect(out).toEqual(['https://img/hoodie.jpg', 'https://img/tay.jpg'])
  })

  it('khớp keyword/category với tủ đồ khi outfit gốc đã mất (bài "Streetwear Phá Cách")', () => {
    const out = resolvePostImages({
      storedImages: [],
      outfitItemIds: [],
      postItems: [
        { keyword: 'Hoodie', category: 'Áo' },
        { keyword: 'Tây', category: 'Quần' },
        { keyword: 'Mặt nạ', category: 'Phụ kiện' },
      ],
      wardrobeItems: WARDROBE,
    })
    expect(out).toEqual([
      'https://img/hoodie.jpg',
      'https://img/tay.jpg',
      'https://img/mask.jpg',
    ])
  })

  it('không dùng trùng 1 ảnh cho 2 món, tối đa 4 ảnh', () => {
    const out = resolvePostImages({
      storedImages: [],
      outfitItemIds: [],
      postItems: [
        { keyword: 'Hoodie', category: 'Áo' },
        { keyword: 'Áo thun', category: 'Áo' },
        { keyword: 'Sweater', category: 'Áo' },
        { keyword: 'Beanie', category: 'Mũ/Nón' },
        { keyword: 'Tây', category: 'Quần' },
      ],
      wardrobeItems: WARDROBE,
    })
    expect(out).toHaveLength(4)
    expect(new Set(out).size).toBe(4)
    expect(out).toContain('https://img/hoodie.jpg')
    expect(out).toContain('https://img/beanie.jpg')
  })

  it('trả [] khi không khớp được gì', () => {
    expect(resolvePostImages({
      storedImages: [],
      outfitItemIds: ['missing'],
      postItems: [{ keyword: 'Váy dạ hội', category: 'Đầm/Váy' }],
      wardrobeItems: WARDROBE,
    })).toEqual([])
  })

  it('normalizeText bỏ dấu để "Tay" khớp "Tây"', () => {
    expect(normalizeText('Tây')).toBe('tay')
    expect(normalizeText('Mặt nạ')).toBe('mat na')
    const out = resolvePostImages({
      storedImages: [],
      outfitItemIds: [],
      postItems: [{ keyword: 'Tay', category: 'Quần' }],
      wardrobeItems: WARDROBE,
    })
    expect(out).toEqual(['https://img/tay.jpg'])
  })
})
