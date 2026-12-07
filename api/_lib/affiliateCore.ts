import { normalizeCategory } from './clothingCategory.js';

/**
 * affiliateCore — gợi ý món còn thiếu từ TỦ ĐỒ THẬT (không hỏi AI) và dựng link.
 *
 * - computeGaps(): luật cố định trên clothing_items, tối đa 3 thẻ.
 * - buildCards(): ghép keyword + link /api/go (link affiliate thật nằm trong env,
 *   KHÔNG bao giờ gửi cho client / không để AI viết URL).
 */



const MARKETS = {
  shopee: { env: 'AFFILIATE_SHOPEE_TEMPLATE', label: 'Shopee' },
  lazada: { env: 'AFFILIATE_LAZADA_TEMPLATE', label: 'Lazada' },
}

const MAX_CARDS = 3
const norm = (v: any) => String(v || '').toLowerCase()
const colorOf = (it: any) => norm(typeof it.color === 'object' ? it.color?.primary : it.color)
const arr = (v: any) => (Array.isArray(v) ? v : [])

// Mùa hiện tại theo giờ VN (UTC+7): Xuân 2-4, Hè 5-8, Thu 9-11, Đông 12-1.
function seasonOf(date: any) {
  const m = new Date(date.getTime() + 7 * 3600 * 1000).getUTCMonth() + 1
  if (m >= 2 && m <= 4) return 'Xuân'
  if (m >= 5 && m <= 8) return 'Hè'
  if (m >= 9 && m <= 11) return 'Thu'
  return 'Đông'
}

const isOuterwear = (it: any) => /khoác|blazer|jacket|hoodie|cardigan|áo len|sweater|vest|gile/.test(norm(it.type) + ' ' + norm(it.custom_type))
const isDressPants = (it: any) => /tây|kaki|trouser|slacks/.test(norm(it.type) + ' ' + norm(it.custom_type))

function mostCommon(list: any) {
  const c: any = {}
  for (const x of list) if (x) c[x] = (c[x] || 0) + 1
  return Object.entries(c).sort((a: any, b: any) => b[1] - a[1])[0]?.[0] || null
}

function computeGaps(rawItems: any, { now= new Date(), gender = null }: any = {}) {
  const items = (rawItems || []).filter((it: any) => it && !it.deletedAt).map((it: any) => ({
    ...it, _cat: normalizeCategory(it.category, it.type, it.custom_type),
  }))
  if (items.length === 0) return []

  const by = (cat: any) => items.filter((i: any) => i._cat === cat)
  const tops = by('tops'), pants = by('pants'), shoes = by('footwear')
  const acc = by('accessories'), hats = by('headwear')
  const season = seasonOf(now)
  const gaps = []
  const officeTop = tops.some((i: any) => arr(i.occasion_tags).includes('Công sở') || i.occasion_primary === 'Công sở')

  // 1) Không có giày → giày theo dịp nhiều nhất trong tủ
  if (shoes.length === 0) {
    const occ = mostCommon(items.flatMap((i: any) => arr(i.occasion_tags).concat(i.occasion_primary)))
    const shoe = occ === 'Công sở' ? 'giày tây da' : occ === 'Thể thao' ? 'giày thể thao' : 'giày sneaker'
    gaps.push({ category: 'footwear', title: shoe[0].toUpperCase() + shoe.slice(1),
      keyword: shoe, reason: 'Tủ của bạn chưa có đôi giày nào.' })
  }

  // Core outfit slots: recommend a basic piece when the wardrobe has items
  // but is missing all tops or bottoms, rather than only suggesting office pants.
  if (tops.length === 0) {
    gaps.push({ category: 'tops', title: 'Áo dễ phối', keyword: 'áo thun cơ bản',
      reason: 'Tủ của bạn chưa có áo để hoàn thiện outfit.' })
  }
  if (pants.length === 0) {
    gaps.push(officeTop
      ? { category: 'pants', title: 'Quần tây', keyword: 'quần tây', reason: 'Bạn có áo đi làm nhưng chưa có quần tây để phối.' }
      : { category: 'pants', title: 'Quần dễ phối', keyword: 'quần dài cơ bản', reason: 'Tủ của bạn chưa có quần hoặc chân váy để hoàn thiện outfit.' })
  }

  // Có áo công sở nhưng chưa có quần tây: gợi ý món đúng dịp.
  if (officeTop && pants.length > 0 && !pants.some(isDressPants)) {
    gaps.push({ category: 'pants', title: 'Quần tây', keyword: 'quần tây',
      reason: 'Bạn có áo đi làm nhưng chưa có quần tây để phối.' })
  }

  // 3) Mùa Thu/Đông mà chưa có áo khoác hợp mùa.
  // Xét cả nhóm 'outerwear' mới (normalizeCategory đã chuyển 'Áo khoác' từ
  // tops sang outerwear) lẫn áo len/hoodie còn nằm trong tops (isOuterwear).
  const coats = [...by('outerwear'), ...tops.filter(isOuterwear)]
  if ((season === 'Thu' || season === 'Đông') &&
      !coats.some((i: any) => (arr(i.season_suggestion).length === 0 || arr(i.season_suggestion).includes(season)))) {
    gaps.push({ category: 'tops', title: 'Áo khoác', keyword: 'áo khoác',
      reason: `Mùa ${season} này tủ chưa có áo khoác phù hợp.` })
  }

  // 4) Chưa có túi / thắt lưng / mũ → 1 phụ kiện, ưu tiên túi
  if (acc.length === 0 && hats.length === 0 && tops.length > 0 && pants.length > 0 && shoes.length > 0) {
    gaps.push({ category: 'accessories', title: 'Túi xách', keyword: 'túi đeo chéo',
      reason: 'Tủ chưa có phụ kiện nào — một chiếc túi giúp outfit hoàn chỉnh hơn.' })
  }

  // 5) Tủ lệch một màu (>=70% và >=5 món) → món trung tính tương phản, loại đang ít nhất
  if (items.length >= 5) {
    const dom = mostCommon(items.map(colorOf))
    const share = items.filter((i: any) => colorOf(i) === dom).length / items.length
    if (dom && share >= 0.7) {
      const contrast = ['đen', 'xanh navy', 'nâu'].includes(dom) ? 'trắng' : 'đen'
      const counts = { tops: tops.length, pants: pants.length }
      const cat = counts.tops <= counts.pants ? 'tops' : 'pants'
      const kind = cat === 'tops' ? 'áo' : 'quần'
      gaps.push({ category: cat, title: `${kind[0].toUpperCase() + kind.slice(1)} màu ${contrast}`,
        keyword: `${kind} ${contrast}`, color: contrast,
        reason: `Gần như toàn bộ tủ màu ${dom}; thêm một món ${contrast} để dễ phối hơn.` })
    }
  }

  // Giới tính (nếu user đã lưu) → từ khoá cụ thể hơn: "quần tây nam". 'other'/chưa có → giữ nguyên.
  const suffix = gender === 'male' ? ' nam' : gender === 'female' ? ' nữ' : ''
  return gaps.slice(0, MAX_CARDS).map((g: any) => ({ ...g, keyword: g.keyword + suffix }))
}

const cleanQuery = (q: any) => String(q || '').replace(/[^\p{L}\p{N}\s\-/]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)

function availableMarkets(env: any = process.env) {
  return Object.entries(MARKETS)
    .filter(([, m]: any) => typeof env[m.env] === 'string' && env[m.env].includes('{query}'))
    .map(([id, m]: any) => ({ id, label: m.label }))
}

function buildCards(gaps: any, env: any = process.env) {
  const markets = availableMarkets(env)
  if (markets.length === 0) return [] // chưa cấu hình affiliate → không hiện thẻ
  return gaps.map((g: any, i: any) => ({
    id: `${g.category}-${i}`,
    category: g.category, title: g.title, reason: g.reason, keyword: g.keyword,
    links: markets.map((m: any) => ({
      market: m.id, label: m.label,
      url: `/api/go?market=${m.id}&cat=${g.category}&q=${encodeURIComponent(cleanQuery(g.keyword))}`,
    })),
  }))
}

// Dựng URL affiliate cuối cùng. Chống open-redirect: host sau khi thay {query}
// bắt buộc trùng host của template (do bạn cấu hình), user chỉ điền được vào {query}.
function resolveRedirect(market: any, query: any, env: any = process.env) {
  const m = (MARKETS as any)[market]
  const tpl = m && env[m.env]
  const q = cleanQuery(query)
  if (!tpl || !tpl.includes('{query}') || !q) return null
  let expectedHost
  try { expectedHost = new URL(tpl.replace('{query}', 'x')).host } catch (_: any) { return null }
  const url = tpl.replace(/\{query\}/g, encodeURIComponent(q))
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.host !== expectedHost) return null
  } catch (_: any) { return null }
  return url
}

export const CATEGORIES_ALLOWED = ['tops', 'pants', 'footwear', 'accessories', 'headwear'];
export { computeGaps, buildCards, resolveRedirect, availableMarkets, cleanQuery, seasonOf, MARKETS };
