import { describe, it, expect } from 'vitest'
import {  selectItems, MAX_ITEMS_IN_PROMPT  } from '../../api/_lib/outfit/itemSelector.ts'

const wardrobe = Array.from({ length: 30 }, (_, i) => ({ id: `top-${i}`, category: 'tops', type: 'Áo thun', color: 'Đen' }))

describe('outfit item selector slot coverage', () => {
  it('reserves a real top, bottom and pair of shoes when each exists beyond the first 25 scores', () => {
    const all = [...wardrobe,
      { id: 'pants-late', category: 'pants', type: 'Quần tây', color: 'Đen' },
      { id: 'shoes-late', category: 'footwear', type: 'Sneaker', color: 'Đen' },
    ]
    const selected = selectItems(all).selected
    expect(selected).toHaveLength(MAX_ITEMS_IN_PROMPT)
    expect(selected.some(i => i.id === 'top-0')).toBe(true)
    expect(selected.some(i => i.id === 'pants-late')).toBe(true)
    expect(selected.some(i => i.id === 'shoes-late')).toBe(true)
  })

  it('does not invent a missing category and keeps selected ids unique', () => {
    const selected = selectItems([{ id: 'a', category: 'tops' }, { id: 'b', category: 'tops' }]).selected
    expect(selected.map(i => i.category)).toEqual(['tops', 'tops'])
    expect(new Set(selected.map(i => i.id)).size).toBe(selected.length)
  })
})
