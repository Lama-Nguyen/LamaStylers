import { describe, expect, it } from 'vitest'
import {  computeGaps, buildCards, resolveRedirect, seasonOf  } from '../../api/_lib/affiliateCore.ts'

const ENV = {
  AFFILIATE_SHOPEE_TEMPLATE: 'https://shope.ee/aff?u=https%3A%2F%2Fshopee.vn%2Fsearch%3Fkeyword%3D{query}',
  AFFILIATE_LAZADA_TEMPLATE: 'https://c.lazada.vn/t/x?url=https%3A%2F%2Fwww.lazada.vn%2Ftag%2F{query}',
}
const nov = new Date('2026-11-25T03:00:00Z') // Thu
const jul = new Date('2026-07-15T03:00:00Z') // Hè
const item = (o) => ({ category: 'tops', type: 'Áo thun', color: 'Trắng', ...o })

describe('affiliate: khoảng trống tủ đồ', () => {
  it('không có giày → thẻ giày theo dịp nhiều nhất', () => {
    const g = computeGaps([item({ occasion_tags: ['Công sở'] }), item({ category: 'pants', type: 'Quần tây', occasion_tags: ['Công sở'] })], { now: jul })
    expect(g.some(x => x.category === 'footwear' && x.keyword === 'giày tây da')).toBe(true)
  })
  it('có giày thì không gợi ý giày; có quần tây thì không gợi ý quần tây', () => {
    const items = [item({ occasion_tags: ['Công sở'] }), item({ category: 'pants', type: 'Quần tây' }), item({ category: 'shoes', type: 'Sneaker' })]
    const g = computeGaps(items, { now: jul })
    expect(g.some(x => x.category === 'footwear')).toBe(false)
    expect(g.some(x => x.keyword === 'quần tây')).toBe(false)
  })
  it('áo công sở nhưng thiếu quần tây → thẻ quần tây', () => {
    const g = computeGaps([item({ occasion_primary: 'Công sở' }), item({ category: 'pants', type: 'Quần jeans' }), item({ category: 'footwear' })], { now: jul })
    expect(g.some(x => x.keyword === 'quần tây')).toBe(true)
  })
  it('áo công sở và chưa có quần → từ khoá quần tây ghép giới tính', () => {
    const g = computeGaps([item({ occasion_primary: 'Công sở' }), item({ category: 'footwear' })], { now: jul, gender: 'male' })
    expect(g.some(x => x.title === 'Quần tây' && x.keyword === 'quần tây nam')).toBe(true)
  })
  it('áo khoác chỉ gợi ý vào Thu/Đông; có áo khoác hợp mùa thì bỏ', () => {
    const base = [item({}), item({ category: 'pants', type: 'Jeans' }), item({ category: 'footwear' }), item({ category: 'accessories' })]
    expect(computeGaps(base, { now: nov }).some(x => x.keyword === 'áo khoác')).toBe(true)
    expect(computeGaps(base, { now: jul }).some(x => x.keyword === 'áo khoác')).toBe(false)
    const withCoat = [...base, item({ type: 'Áo khoác', season_suggestion: ['Thu', 'Đông'] })]
    expect(computeGaps(withCoat, { now: nov }).some(x => x.keyword === 'áo khoác')).toBe(false)
  })
  it('tủ lệch một màu → thẻ trung tính tương phản; tối đa 3 thẻ; món đã xoá không tính', () => {
    const blacks = Array.from({ length: 6 }, () => item({ color: 'Đen' }))
    // Dùng tháng 7 (không cần áo khoác) để 3 thẻ ưu tiên cao nhất gồm cả thẻ màu.
    const g = computeGaps([...blacks, item({ deletedAt: 1, category: 'footwear' })], { now: jul })
    expect(g.length <= 3).toBe(true)
    expect(g.some(x => x.color === 'trắng')).toBe(true)
    expect(g.some(x => x.category === 'footwear')).toBe(true) // giày đã xoá không tính là có
  })
  it('tủ rỗng → không có thẻ; danh mục cũ "shoes" được hiểu là giày', () => {
    expect(computeGaps([]).length).toBe(0)
    const g = computeGaps([item({}), item({ category: 'shoes' })], { now: jul })
    expect(g.some(x => x.category === 'footwear')).toBe(false)
  })
  it('giới tính được ghép vào từ khoá; "other"/chưa có thì giữ nguyên', () => {
    const items = [item({ occasion_primary: 'Công sở' }), item({ category: 'pants', type: 'Jeans' }), item({ category: 'footwear' })]
    expect(computeGaps(items, { now: jul, gender: 'male' }).find(x => x.title === 'Quần tây').keyword).toBe('quần tây nam')
    expect(computeGaps(items, { now: jul, gender: 'female' }).find(x => x.title === 'Quần tây').keyword).toBe('quần tây nữ')
    expect(computeGaps(items, { now: jul, gender: 'other' }).find(x => x.title === 'Quần tây').keyword).toBe('quần tây')
  })
  it('outfit thiếu slot: tủ chỉ có áo thì đề xuất quần và giày; nếu chỉ có quần thì đề xuất áo', () => {
    const topsOnly = computeGaps([item()], { now: jul, gender: 'male' })
    expect(topsOnly.some(x => x.category === 'pants' && x.keyword === 'quần dài cơ bản nam')).toBe(true)
    expect(topsOnly.some(x => x.category === 'footwear')).toBe(true)
    const pantsOnly = computeGaps([item({ category: 'pants', type: 'Jeans' }), item({ category: 'footwear' })], { now: jul })
    expect(pantsOnly.some(x => x.category === 'tops' && x.keyword === 'áo thun cơ bản')).toBe(true)
  })
  it('seasonOf theo giờ VN', () => { expect(seasonOf(nov)).toBe('Thu'); expect(seasonOf(jul)).toBe('Hè') })
})

describe('affiliate: link do server dựng', () => {
  it('chưa cấu hình env → không có thẻ; có env → chỉ link /api/go, không lộ template', () => {
    expect(buildCards([{ category: 'pants', title: 'Quần tây', keyword: 'quần tây', reason: 'r' }], {}).length).toBe(0)
    const cards = buildCards([{ category: 'pants', title: 'Quần tây', keyword: 'quần tây', reason: 'r' }], ENV)
    expect(cards[0].links.length).toBe(2)
    expect(cards[0].links[0].url.startsWith('/api/go?market=shopee')).toBe(true)
    expect(JSON.stringify(cards).includes('shope.ee')).toBe(false)
  })
  it('resolveRedirect: mã hoá query, chặn sàn lạ và chặn đổi host', () => {
    const u = resolveRedirect('shopee', 'quần tây', ENV)
    expect(u.startsWith('https://shope.ee/aff?u=')).toBe(true)
    expect(u.includes(encodeURIComponent('quần tây'))).toBe(true)
    expect(resolveRedirect('evil', 'x', ENV)).toBe(null)
    expect(resolveRedirect('shopee', '', ENV)).toBe(null)
    // template để {query} ở vị trí host → host đích đổi theo user → phải bị chặn
    const bad = { AFFILIATE_SHOPEE_TEMPLATE: 'https://{query}.example.com/x' }
    expect(resolveRedirect('shopee', 'evil.com/', bad)).toBe(null)
  })
})
