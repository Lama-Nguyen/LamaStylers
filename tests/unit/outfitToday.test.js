import { describe, expect, it } from 'vitest'
import { rankOutfitsToday, pickOutfitToday, everydayScore, scoreWeather } from '../../src/lib/outfitToday.js'

const item = (over = {}) => ({
  id: over.id || 'x',
  type: over.type || 'T-shirt',
  category: over.category || 'tops',
  color: over.color || 'Trắng',
  material: over.material || 'Cotton',
  ...over,
})

const wardrobe = [
  item({ id: 't1', type: 'T-shirt' }),
  item({ id: 'h1', type: 'Hoodie' }),
  item({ id: 'p1', type: 'Quần jeans', category: 'pants' }),
  item({ id: 's1', type: 'Giày sneaker', category: 'footwear' }),
  item({ id: 'm1', type: 'Mặt nạ', category: 'accessories' }),
  item({ id: 'w1', type: 'Tóc giả', category: 'headwear' }),
]

const fav = (over = {}) => ({
  id: over.id || 'f1',
  routeName: over.routeName || 'Outfit A',
  items: over.items || ['t1', 'p1', 's1'],
  season: over.season || '',
  ...over,
})

describe('outfitToday (v3.1.33)', () => {
  it('món độc lạ bị trừ điểm thường nhật', () => {
    expect(everydayScore(fav({ items: ['t1', 'p1', 's1'] }), wardrobe)).toBe(100)
    expect(everydayScore(fav({ items: ['t1', 'p1', 's1', 'm1'] }), wardrobe)).toBe(75)
    expect(everydayScore(fav({ items: ['t1', 'p1', 's1', 'm1', 'w1'] }), wardrobe)).toBe(50)
  })

  it('trời nóng 30°: outfit có hoodie điểm thời tiết thấp hơn outfit thoáng mát', () => {
    const hot = { tempC: 30, condition: 'Nắng', precipProbMax: 0 }
    const light = scoreWeather(fav({ items: ['t1', 'p1', 's1'] }), wardrobe, hot)
    const heavy = scoreWeather(fav({ items: ['h1', 'p1', 's1'] }), wardrobe, hot)
    expect(light.score).toBeGreaterThan(heavy.score)
  })

  it('trời lạnh 15°: outfit có hoodie điểm thời tiết cao hơn outfit thoáng mát', () => {
    const cold = { tempC: 15, condition: 'Lạnh', precipProbMax: 0 }
    const light = scoreWeather(fav({ items: ['t1', 'p1', 's1'] }), wardrobe, cold)
    const heavy = scoreWeather(fav({ items: ['h1', 'p1', 's1'] }), wardrobe, cold)
    expect(heavy.score).toBeGreaterThan(light.score)
  })

  it('mùa khớp được điểm mùa cao hơn mùa lệch', () => {
    const weather = { tempC: 24, condition: 'Nhiều mây', precipProbMax: 0 }
    const date = new Date('2026-12-02T08:00:00+07:00') // tháng 12 = Đông
    const winter = scoreWeather(fav({ season: 'Đông' }), wardrobe, weather, date)
    const summer = scoreWeather(fav({ season: 'Hè' }), wardrobe, weather, date)
    expect(winter.score).toBeGreaterThan(summer.score)
  })

  it('không có thời tiết → weatherScore null, xếp theo độ thường nhật', () => {
    const ranked = rankOutfitsToday(
      [fav({ id: 'a', items: ['t1', 'p1', 's1', 'm1', 'w1'] }), fav({ id: 'b', items: ['t1', 'p1', 's1'] })],
      wardrobe, null,
    )
    expect(ranked[0].outfit.id).toBe('b')
    expect(ranked[0].weatherScore).toBeNull()
    expect(ranked[0].reasons.join(' ')).toMatch(/Chưa có thời tiết/)
  })

  it('không biết khả năng mưa (precipProbMax null) → điểm mưa trung tính 14, không tính như trời khô', () => {
    const unknown = scoreWeather(fav({ items: ['t1', 'p1', 's1'] }), wardrobe, { tempC: 24, condition: 'Nhiều mây', precipProbMax: null })
    // 24° → nhiệt 40, không ghi mùa → mùa 15, mưa không biết → 14.
    expect(unknown.score).toBe(69)
    expect(unknown.reasons.join(' ')).toMatch(/Chưa rõ trời có mưa không/)
    const dry = scoreWeather(fav({ items: ['t1', 'p1', 's1'] }), wardrobe, { tempC: 24, condition: 'Nhiều mây', precipProbMax: 0 })
    expect(dry.score).toBe(75)
    const rainy = scoreWeather(fav({ items: ['t1', 'p1', 's1'] }), wardrobe, { tempC: 24, condition: 'Nhiều mây', precipProbMax: 86 })
    expect(rainy.score).toBe(63)
  })

  it('pickOutfitToday loại outfit hôm trước (excludeId)', () => {
    const ranked = rankOutfitsToday(
      [fav({ id: 'a', items: ['t1', 'p1', 's1'] }), fav({ id: 'b', items: ['t1', 'p1', 's1'] })],
      wardrobe, { tempC: 24, condition: 'Nắng', precipProbMax: 0 },
    )
    const pick = pickOutfitToday(
      [fav({ id: 'a', items: ['t1', 'p1', 's1'] }), fav({ id: 'b', items: ['t1', 'p1', 's1'] })],
      wardrobe, { tempC: 24, condition: 'Nắng', precipProbMax: 0 }, ranked[0].outfit.id,
    )
    expect(pick.outfit.id).not.toBe(ranked[0].outfit.id)
    expect(pick.reasons.join(' ')).toMatch(/thả ❤️/)
  })

  it('không có outfit yêu thích → null', () => {
    expect(pickOutfitToday([], wardrobe, null)).toBeNull()
  })
})
