// (v3.1.38) topUpOutfitsWithWardrobeCombos: AI trả 3 outfit nhưng 2 bộ
// món trùng nhau → dedupe chỉ giữ 1; lấp đủ 3 bằng tổ hợp mới từ tủ,
// giữ tên AI đã đặt cho các outfit bị loại.
import { describe, it, expect } from 'vitest'
import { topUpOutfitsWithWardrobeCombos } from '../../api/_lib/outfit/outfitDeduplicator.ts'

const ITEMS = new Map([
  ['t1', { category: 'tops', type: 'T-shirt' }],
  ['t2', { category: 'tops', type: 'Hoodie' }],
  ['t3', { category: 'tops', type: 'Sweater' }],
  ['p1', { category: 'pants', type: 'Quần jeans' }],
  ['p2', { category: 'pants', type: 'Quần tây' }],
  ['s1', { category: 'footwear', type: 'Giày sneaker' }],
  ['s2', { category: 'footwear', type: 'Giày tây' }],
  ['h1', { category: 'headwear', type: 'Beanie' }],
  ['a1', { category: 'accessories', type: 'Dây chuyền' }],
  ['a2', { category: 'accessories', type: 'Nhẫn' }],
  ['a3', { category: 'accessories', type: 'Đồng hồ' }],
])

const fp = (items) => [...items].sort().join('|')

describe('topUpOutfitsWithWardrobeCombos (v3.1.38)', () => {
  it('lấp đủ 3 outfit, mỗi outfit 4 món, bộ món khác nhau, giữ tên AI', () => {
    const kept = [{ routeName: 'A', items: ['p1', 't1', 't2', 's1'] }]
    const dropped = [
      { routeName: 'B', items: ['p1', 't1', 't2', 's1'] },
      { routeName: 'C', items: ['p1', 't1', 't2', 's1'] },
    ]
    const out = topUpOutfitsWithWardrobeCombos(kept, dropped, ITEMS, [], false, 3)
    expect(out).toHaveLength(3)
    expect(out.map((o) => o.routeName)).toEqual(['A', 'B', 'C'])
    for (const o of out) expect(o.items).toHaveLength(4)
    const fps = out.map((o) => fp(o.items))
    expect(new Set(fps).size).toBe(3)
  })

  it('tủ không có giày → lấp bằng phụ kiện, vẫn đủ 3 outfit', () => {
    const noShoes = new Map([...ITEMS].filter(([k]) => !['s1', 's2'].includes(k)))
    const kept = [{ routeName: 'A', items: ['p1', 't1', 't2', 'a1'] }]
    const dropped = [
      { routeName: 'B', items: ['p1', 't1', 't2', 'a1'] },
      { routeName: 'C', items: ['p1', 't1', 't2', 'a1'] },
    ]
    const out = topUpOutfitsWithWardrobeCombos(kept, dropped, noShoes, [], false, 3)
    expect(out).toHaveLength(3)
    for (const o of out) expect(o.items).toHaveLength(4)
    expect(new Set(out.map((o) => fp(o.items))).size).toBe(3)
  })

  it('không lấp trùng bộ món với outfit đã có', () => {
    const kept = [{ routeName: 'A', items: ['p1', 't1', 't2', 's1'] }]
    const dropped = [{ routeName: 'B', items: ['p1', 't1', 't2', 's1'] }]
    const existing = [{ items: ['p1', 't1', 't2', 's2'] }]
    const out = topUpOutfitsWithWardrobeCombos(kept, dropped, ITEMS, existing, false, 3)
    expect(out).toHaveLength(2)
    expect(fp(out[1].items)).not.toBe(fp(['p1', 't1', 't2', 's2']))
    expect(fp(out[1].items)).not.toBe(fp(['p1', 't1', 't2', 's1']))
  })

  it('đã đủ 3 thì không lấp thêm', () => {
    const kept = [
      { routeName: 'A', items: ['p1', 't1', 't2', 's1'] },
      { routeName: 'B', items: ['p2', 't1', 't3', 's2'] },
      { routeName: 'C', items: ['p1', 't3', 't2', 's2'] },
    ]
    const out = topUpOutfitsWithWardrobeCombos(kept, [{ routeName: 'D', items: ['p1', 't1', 't2', 's1'] }], ITEMS, [], false, 3)
    expect(out).toHaveLength(3)
  })

  it('tủ quá ít món, không còn tổ hợp mới → giữ nguyên số đã có', () => {
    const tiny = new Map([
      ['t1', { category: 'tops', type: 'T-shirt' }],
      ['t2', { category: 'tops', type: 'Hoodie' }],
      ['p1', { category: 'pants', type: 'Quần jeans' }],
      ['s1', { category: 'footwear', type: 'Giày sneaker' }],
    ])
    const kept = [{ routeName: 'A', items: ['p1', 't1', 't2', 's1'] }]
    const dropped = [{ routeName: 'B', items: ['p1', 't1', 't2', 's1'] }]
    const out = topUpOutfitsWithWardrobeCombos(kept, dropped, tiny, [], false, 3)
    expect(out).toHaveLength(1)
  })
})
