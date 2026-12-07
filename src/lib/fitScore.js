// Điểm phù hợp outfit — tính từ dữ liệu thật trong tủ đồ.
//
// (v3.1.29) Bảng outfits KHÔNG có cột scores/match_percentage, và job tạo
// outfit bằng AI cũng không lưu điểm AI trả về → mọi outfit đều hiện 0%.
// Trong khi chờ lưu điểm AI, tính điểm heuristic từ chính các món trong
// outfit: màu sắc hài hoà, đủ món (tỉ lệ), chất liệu đồng nhất, mùa/dịp
// khớp nhau. Khi outfit đã có scores (AI trả về và được lưu) thì dùng
// điểm AI thay vì heuristic.

const NEUTRALS = new Set(['đen', 'trắng', 'xám', 'be', 'nâu', 'kem', 'bạc', 'vàng gold', 'ghi'])

function colorFamily(color) {
  const c = String(color || '').toLowerCase().trim()
  if (!c || c === 'không xác định') return null
  if (c.includes('nhiều màu')) return 'multi'
  if (NEUTRALS.has(c)) return 'neutral'
  if (c.includes('xanh lá') || c.includes('xanh rêu') || c.includes('xanh mint')) return 'green'
  if (c.includes('xanh')) return 'blue'
  if (c.includes('đỏ') || c.includes('cam') || c.includes('vàng')) return 'warm'
  if (c.includes('hồng') || c.includes('tím')) return 'pink'
  return 'other'
}

function splitList(v) {
  return String(v || '').split(/[,/;]/).map((s) => s.trim().toLowerCase()).filter(Boolean)
}

function colorOf(item) {
  const c = item?.color
  if (!c) return ''
  if (typeof c === 'string') return c
  return c.primary || c.main || ''
}

function catOf(item) {
  return String(item?.category || item?.type || '').toLowerCase()
}

function clamp(n) {
  const v = Math.round(Number(n))
  if (!Number.isFinite(v)) return 70
  return Math.max(0, Math.min(100, v))
}

// outfit: { items: [id | món đồ], season, occasion, style, scores?, matchPercentage? }
// wardrobeItems: mảng món đồ đầy đủ (để map id → món).
export function getOutfitFit(outfit, wardrobeItems = []) {
  // 1) Điểm AI đã lưu (khi có) — ưu tiên dùng.
  if (outfit?.scores && typeof outfit.scores === 'object') {
    const keys = ['color', 'proportion', 'material', 'style']
    const vals = keys.map((k) => Number(outfit.scores[k])).filter((n) => Number.isFinite(n))
    if (vals.length) {
      const total = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
      return {
        total,
        scores: {
          color: Number.isFinite(Number(outfit.scores.color)) ? Number(outfit.scores.color) : total,
          proportion: Number.isFinite(Number(outfit.scores.proportion)) ? Number(outfit.scores.proportion) : total,
          material: Number.isFinite(Number(outfit.scores.material)) ? Number(outfit.scores.material) : total,
          style: Number.isFinite(Number(outfit.scores.style)) ? Number(outfit.scores.style) : total,
        },
      }
    }
  }
  const stored = Number(outfit?.matchPercentage)
  if (Number.isFinite(stored) && stored > 0) {
    const total = clamp(stored)
    return { total, scores: { color: total, proportion: total, material: total, style: total } }
  }

  // 2) Heuristic từ món đồ thật.
  const byId = new Map((wardrobeItems || []).map((it) => [it?.id, it]))
  const rawIds = Array.isArray(outfit?.items) ? outfit.items : []
  const items = rawIds
    .map((it) => (typeof it === 'string' ? byId.get(it) : it))
    .filter((it) => it && typeof it === 'object')
  if (items.length === 0) {
    // Không map được món nào (dữ liệu cũ): điểm trung tính, không 0%.
    return { total: 70, scores: { color: 70, proportion: 70, material: 70, style: 70 } }
  }

  // Màu sắc: càng ít nhóm màu (ngoài màu trung tính) càng hài hoà.
  const families = new Set()
  let hasColor = false
  for (const it of items) {
    const f = colorFamily(colorOf(it))
    if (f) { hasColor = true; if (f !== 'neutral') families.add(f) }
  }
  let color
  if (!hasColor) color = 70
  else if (families.size <= 1) color = 90
  else if (families.size === 2) color = 82
  else if (families.size === 3) color = 68
  else color = 52

  // Tỉ lệ: đủ thân trên + thân dưới + giày/phụ kiện.
  const cats = items.map(catOf)
  const hasTop = cats.some((c) => ['tops', 'dresses', 'outerwear'].includes(c) || c.includes('áo') || c.includes('đầm') || c.includes('váy'))
  const hasBottom = cats.some((c) => c === 'pants' || c.includes('quần'))
  const hasShoes = cats.some((c) => c === 'footwear' || c.includes('giày') || c.includes('dép'))
  const hasAcc = cats.some((c) => ['accessories', 'headwear'].includes(c) || c.includes('phụ kiện') || c.includes('mũ'))
  let proportion
  if (hasTop && hasBottom) proportion = 85 + (hasShoes ? 5 : 0) + (hasAcc ? 5 : 0)
  else if (hasTop || hasBottom) proportion = 62
  else if (items.length === 1) proportion = 55
  else proportion = 70
  proportion = Math.min(proportion, 96)

  // Chất liệu: càng ít chất liệu khác nhau càng đồng nhất.
  const mats = new Set(items.map((it) => String(it?.material || '').toLowerCase().trim()).filter((m) => m && m !== 'không xác định'))
  const material = mats.size === 0 ? 70 : mats.size <= 2 ? 86 : mats.size === 3 ? 72 : 58

  // Phong cách: mùa + dịp của outfit có khớp với món đồ không.
  const outfitSeasons = new Set(splitList(outfit?.season))
  const outfitOccasions = new Set(splitList(outfit?.occasion))
  const matchPart = (outfitSet, itemField) => {
    if (outfitSet.size === 0) return null
    let known = false
    for (const it of items) {
      const parts = splitList(it?.[itemField])
      if (!parts.length) continue
      known = true
      if (parts.some((p) => outfitSet.has(p))) return 88
    }
    return known ? 55 : null
  }
  const seasonScore = matchPart(outfitSeasons, 'season')
  const occasionScore = matchPart(outfitOccasions, 'occasion')
  const knownScores = [seasonScore, occasionScore].filter((v) => v !== null)
  const style = knownScores.length ? Math.round(knownScores.reduce((a, b) => a + b, 0) / knownScores.length) : 70

  const scores = { color: clamp(color), proportion: clamp(proportion), material: clamp(material), style: clamp(style) }
  const total = Math.round((scores.color + scores.proportion + scores.material + scores.style) / 4)
  return { total, scores }
}

export default getOutfitFit
