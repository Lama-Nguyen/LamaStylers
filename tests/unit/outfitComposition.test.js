import { describe, expect, it } from 'vitest'
import { enforceOutfitComposition } from '../../api/_lib/outfit/outfitDeduplicator.ts'

const ITEMS = new Map([
  ['t1', { category: 'tops', type: 'T-shirt' }],
  ['t2', { category: 'tops', type: 'Hoodie' }],
  ['t3', { category: 'tops', type: 'Sweater' }],
  ['p1', { category: 'pants', type: 'Quần jeans' }],
  ['p2', { category: 'pants', type: 'Quần tây' }],
  ['s1', { category: 'footwear', type: 'Giày sneaker' }],
  ['s2', { category: 'footwear', type: 'Giày tây' }],
  ['h1', { category: 'headwear', type: 'Beanie' }],
  ['h2', { category: 'headwear', type: 'Mũ lưỡi trai' }],
  ['a1', { category: 'accessories', type: 'Dây chuyền' }],
  ['a2', { category: 'accessories', type: 'Nhẫn' }],
  ['a3', { category: 'accessories', type: 'Đồng hồ' }],
])

const cat = (id) => ITEMS.get(id)?.category

describe('enforceOutfitComposition (v3.1.33)', () => {
  it('không yêu cầu phối thêm → 1 quần + 2 áo + 1 giày, không mũ/phụ kiện', () => {
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['t1', 't2', 'p1', 's1', 'h1', 'a1', 'a2', 'a3'] }],
      ITEMS, false,
    )
    expect(out).toHaveLength(1)
    expect(out[0].items).toEqual(['p1', 't1', 't2', 's1'])
    expect(out[0].items.filter((i) => cat(i) === 'headwear')).toHaveLength(0)
    expect(out[0].items.filter((i) => cat(i) === 'accessories')).toHaveLength(0)
  })

  it('yêu cầu phối thêm → tối đa 1 mũ + 2 phụ kiện, tổng tối đa 5 món', () => {
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['p1', 't1', 's1', 'h1', 'h2', 'a1', 'a2', 'a3'] }],
      ITEMS, true,
    )
    expect(out).toHaveLength(1)
    expect(out[0].items.length).toBeLessThanOrEqual(5)
    expect(out[0].items.filter((i) => cat(i) === 'headwear')).toHaveLength(1)
    expect(out[0].items.filter((i) => cat(i) === 'accessories').length).toBeLessThanOrEqual(2)
    expect(out[0].items.filter((i) => cat(i) === 'pants')).toHaveLength(1)
    expect(out[0].items.filter((i) => cat(i) === 'footwear')).toHaveLength(1)
  })

  it('cắt thừa: 2 quần + 3 áo + 2 giày → chỉ giữ 1 quần, 2 áo, 1 giày', () => {
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['t1', 't2', 't3', 'p1', 'p2', 's1', 's2'] }],
      ITEMS, false,
    )
    expect(out[0].items).toEqual(['p1', 't1', 't2', 's1'])
  })

  it('outfit 2 món được lấp từ tủ đồ cho đủ 4 món (v3.1.37)', () => {
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['t1', 'p1'] }],
      ITEMS, false,
    )
    expect(out).toHaveLength(1)
    expect(out[0].items).toEqual(['p1', 't1', 's1', 't2'])
  })

  it('outfit 2 món, tủ không có giày → lấp bằng áo + phụ kiện trong tủ (v3.1.37)', () => {
    const noShoes = new Map([...ITEMS].filter(([k]) => !['s1', 's2'].includes(k)))
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['t1', 'p1'] }],
      noShoes, false,
    )
    expect(out).toHaveLength(1)
    expect(out[0].items).toEqual(['p1', 't1', 't2', 'a1'])
  })

  it('outfit 1 món bị loại', () => {
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['t1'] }, { routeName: 'Y', items: ['t1', 'p1', 's1'] }],
      ITEMS, false,
    )
    expect(out).toHaveLength(1)
    expect(out[0].routeName).toBe('Y')
  })

  it('3 món lõi (áo + quần, không giày) được lấp giày từ tủ cho đủ 4 (v3.1.37)', () => {
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['t1', 't2', 'p1'] }],
      ITEMS, false,
    )
    expect(out).toHaveLength(1)
    expect(out[0].items).toEqual(['p1', 't1', 't2', 's1'])
  })

  it('tủ không có giày → lấp món thứ 4 bằng phụ kiện của AI (v3.1.36)', () => {
    const noShoes = new Map([...ITEMS].filter(([k]) => !['s1', 's2'].includes(k)))
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['p1', 't1', 't2', 'a1'] }],
      noShoes, false,
    )
    expect(out).toHaveLength(1)
    expect(out[0].items).toEqual(['p1', 't1', 't2', 'a1'])
  })

  it('tủ có giày → không lấp bằng phụ kiện khi user không yêu cầu (lấp giày từ tủ)', () => {
    const out = enforceOutfitComposition(
      [{ routeName: 'X', items: ['p1', 't1', 't2', 'a1'] }],
      ITEMS, false,
    )
    expect(out).toHaveLength(1)
    expect(out[0].items).toEqual(['p1', 't1', 't2', 's1'])
    expect(out[0].items.filter((i) => cat(i) === 'accessories')).toHaveLength(0)
  })
})
