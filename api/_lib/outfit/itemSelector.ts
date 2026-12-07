import { normalizeCategory } from '../clothingCategory.js';

const MAX_ITEMS_IN_PROMPT = 25

const categoryOf = (item: any) => normalizeCategory(item.category, item.type, item.custom_type)

const BASIC_COLOR_TERMS = ['đen', 'den', 'trắng', 'trang', 'xám', 'xam', 'be', 'kem', 'nude', 'nâu nhạt']

function isBasicColor(color: any) {
  if (!color) return true
  const c = color.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
  return BASIC_COLOR_TERMS.some((b: any) => c.includes(b))
}

function hasPattern(pattern: any) {
  if (!pattern) return false
  return !['trơn', 'tron', 'plain', 'solid'].includes(
    pattern.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  )
}

const SEASON_RULES = [
  { textHints: ['lạnh', 'rét', 'đông'],    fieldHints: ['thu/đông', 'thu đông', 'thu', 'đông', 'winter', 'fall', 'cả năm', 'all year'] },
  { textHints: ['nóng', 'hè', 'mùa hè'],  fieldHints: ['xuân/hè', 'xuan he', 'xuân', 'hè', 'summer', 'spring', 'cả năm', 'all year'] },
  { textHints: ['mưa'],                    fieldHints: ['thu/đông', 'cả năm', 'all year'] },
]
const OCCASION_RULES = [
  { textHints: ['làm', 'công sở', 'office'], fieldHints: ['công sở', 'cong so', 'work', 'office'] },
  { textHints: ['tiệc', 'party', 'sự kiện'], fieldHints: ['tiệc', 'party', 'sự kiện', 'event'] },
  { textHints: ['chơi', 'dạo', 'dão phố'],   fieldHints: ['dạo phố', 'casual', 'dạo', 'đi chơi'] },
]

function textIncludes(text: any, hints: any) {
  return hints.some((h: any) => text.includes(h))
}

function itemFieldIncludes(fieldValue: any, hints: any) {
  // (v3.1.16) Mùa/dịp giờ lưu nhiều giá trị nối bằng dấu phẩy ("Thu, Đông")
  // nên chuẩn hoá dấu phẩy/gạch chéo thành khoảng trắng trước khi khớp, và
  // khớp cả gợi ý sau khi chuẩn hoá ("thu/đông" → "thu đông").
  const f = (fieldValue || '').toLowerCase().replace(/[,/]/g, ' ')
  return !f || hints.some((h: any) => f.includes(String(h).toLowerCase().replace(/[,/]/g, ' ')))
}

function applyContextFilter(items: any, userText: any) {
  if (!userText) return { filtered: items, contextFallback: false }

  const text = userText.toLowerCase()

  const activeSeasonRule  = SEASON_RULES.find((r: any) => textIncludes(text, r.textHints))
  const activeOccasionRule = OCCASION_RULES.find((r: any) => textIncludes(text, r.textHints))

  if (!activeSeasonRule && !activeOccasionRule) {
    return { filtered: items, contextFallback: false }
  }

  const filtered = items.filter((i: any) => {
    const seasonOk   = !activeSeasonRule  || itemFieldIncludes(i.season || i.recommended_season, activeSeasonRule.fieldHints)
    const occasionOk = !activeOccasionRule || itemFieldIncludes(i.occasion, activeOccasionRule.fieldHints)
    return seasonOk && occasionOk
  })

  if (filtered.length < 4) {
    return { filtered: items, contextFallback: true }
  }
  return { filtered, contextFallback: false }
}

function scoreItem(item: any, usageCount: any) {
  let score = 50

  // Đa dạng: phạt nặng đồ đã dùng nhiều trong các outfit gần đây
  // (-6/lần thay vì -3) để AI không lặp đi lặp lại cùng vài món "ruột".
  const uses = Math.min(usageCount[item.id] || 0, 5)
  score -= uses * 6

  if (!isBasicColor(item.color)) score += 10
  if (hasPattern(item.pattern))   score += 8
  if (uses === 0)                 score += 5

  const category = categoryOf(item)
  const isFootwear = category === 'footwear'
  if (isFootwear)                  score += 15
  if (category === 'accessories') score += 4

  return score
}

function selectItems(items: any, userText: any = null, recentOutfits: any = []) {
  if (!items?.length) return { selected: [], contextFallback: false }

  const usageCount: any = {}
  for (const outfit of recentOutfits) {
    for (const id of (outfit.items || outfit.itemIds || [])) {
      usageCount[id] = (usageCount[id] || 0) + 1
    }
  }

  const { filtered, contextFallback } = applyContextFilter(items, userText)

  const scored = filtered.map((item: any) => ({ ...item, _score: scoreItem(item, usageCount) }))
  scored.sort((a: any, b: any) => b._score - a._score)

  const selected = scored.slice(0, MAX_ITEMS_IN_PROMPT).map(({ _score, ...i }: any) => i)

  // Reserve room for real items in each available outfit slot before filling
  // remaining capacity by score. This avoids a high-scoring accessories-only
  // prompt when tops, bottoms or shoes exist farther down the wardrobe list.
  const selectedIds = new Set(selected.map((i: any) => i.id))
  for (const requiredCategory of ['tops', 'pants', 'dresses', 'outerwear', 'footwear']) {
    if (selected.some((i: any) => categoryOf(i) === requiredCategory)) continue
    const candidate = scored.find((i: any) => categoryOf(i) === requiredCategory && !selectedIds.has(i.id))
    if (!candidate) continue
    const { _score, ...item } = candidate
    if (selected.length >= MAX_ITEMS_IN_PROMPT) selected.pop()
    selected.push(item)
    selectedIds.add(item.id)
  }

  return { selected, contextFallback }
}

export { selectItems, MAX_ITEMS_IN_PROMPT };
