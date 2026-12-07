// "Outfit nên mặc hôm nay" — chọn từ outfit YÊU THÍCH của user.
//
// (v3.1.33) Thay mục "Outfit gần đây" trên trang chủ bằng gợi ý mỗi ngày:
// - Thang đánh giá theo THỜI TIẾT (0–100): nhiệt độ 50 + mùa 30 + mưa 20.
// - Ưu tiên outfit THƯỜNG NHẬT: trừ điểm món "độc lạ" (mặt nạ, tóc giả…),
//   outfit có từ 2 món độc lạ trở lên bị loại (trừ khi không còn lựa chọn).
// - Không lặp lại: outfit đã gợi ý hôm trước không được gợi ý lại hôm sau
//   (HomePage lưu lựa chọn hôm nay vào localStorage, hôm sau loại nó ra).
// - Kèm lí do bằng tiếng Việt (nhiệt độ, mưa, đã yêu thích, thường nhật).
// Thuần tính toán, không gọi AI.

const UNUSUAL_KEYWORDS = ['mặt nạ', 'toc gia', 'tóc giả', 'wig', 'phòng độc', 'gas mask', 'hóa trang', 'hoa trang']

const HEAVY_TYPES = ['hoodie', 'sweater', 'áo len', 'áo khoác', 'jacket', 'coat', 'len']
const LIGHT_TYPES = ['t-shirt', 'áo thun', 'tank', 'áo ba lỗ', 'shorts', 'quần short', 'quần đùi']

function itemText(it) {
  return `${it?.type || ''} ${it?.display_name || ''} ${it?.sub_type || ''}`.toLowerCase()
}

function isHeavy(it) {
  const t = itemText(it)
  return HEAVY_TYPES.some((k) => t.includes(k))
}

function isLight(it) {
  const t = itemText(it)
  return LIGHT_TYPES.some((k) => t.includes(k))
}

export function currentSeason(date = new Date()) {
  const m = date.getMonth() + 1
  if (m >= 3 && m <= 5) return 'Xuân'
  if (m >= 6 && m <= 8) return 'Hè'
  if (m >= 9 && m <= 11) return 'Thu'
  return 'Đông'
}

function splitList(v) {
  return String(v || '').split(/[,/;]/).map((s) => s.trim().toLowerCase()).filter(Boolean)
}

function resolveItems(outfit, wardrobeItems = []) {
  const byId = new Map((wardrobeItems || []).map((it) => [it?.id, it]))
  const rawIds = Array.isArray(outfit?.items) ? outfit.items : []
  return rawIds
    .map((it) => (typeof it === 'string' ? byId.get(it) : it))
    .filter((it) => it && typeof it === 'object')
}

function unusualCount(items) {
  return items.filter((it) => UNUSUAL_KEYWORDS.some((k) => itemText(it).includes(k))).length
}

// Điểm thường nhật: 100, trừ 25 mỗi món độc lạ (tối thiểu 0).
export function everydayScore(outfit, wardrobeItems = []) {
  const items = resolveItems(outfit, wardrobeItems)
  const n = unusualCount(items)
  return Math.max(0, 100 - 25 * n)
}

// Điểm hợp thời tiết hôm nay (0–100) + lí do.
export function scoreWeather(outfit, wardrobeItems = [], weather = null, date = new Date()) {
  const items = resolveItems(outfit, wardrobeItems)
  const reasons = []
  if (!weather || !Number.isFinite(Number(weather.tempC))) {
    return { score: null, reasons: ['Chưa có thời tiết — gợi ý theo tủ đồ của bạn.'] }
  }
  const tempC = Number(weather.tempC)
  const condition = String(weather.condition || '')
  // (v3.1.34) Khả năng mưa có thể KHÔNG BIẾT (WeatherAPI fallback trả
  // precipProbMax null — đã làm điểm nhảy 74→83 giữa 2 lần tải ngày
  // 02/12). Không biết thì cho điểm trung tính 14/20, KHÔNG tính như
  // trời khô (20/20) cũng không tính như mưa (8/20).
  const precipRaw = weather.precipProbMax
  const precip = Number(precipRaw)
  const precipKnown = precipRaw !== null && precipRaw !== undefined && Number.isFinite(precip)
  const mentionsRain = /mưa/i.test(condition)
  const isRain = mentionsRain || (precipKnown && precip >= 50)

  // Nhiệt độ: 50 điểm.
  let tempScore = 30
  const heavyN = items.filter(isHeavy).length
  const lightN = items.filter(isLight).length
  if (tempC >= 28) {
    tempScore = 30 + lightN * 8 - heavyN * 12
    reasons.push(`Hôm nay ${Math.round(tempC)}°, trời nóng — outfit này ${heavyN ? 'hơi ấm, cân nhắc bỏ lớp ngoài' : 'thoáng mát'}.`)
  } else if (tempC <= 20) {
    tempScore = 30 + heavyN * 8 - lightN * 12
    reasons.push(`Hôm nay ${Math.round(tempC)}°, trời lạnh — outfit này ${heavyN ? 'đủ ấm' : 'hơi mỏng, nên thêm áo khoác'}.`)
  } else {
    tempScore = 40 + (items.length >= 4 ? 5 : 0)
    reasons.push(`Hôm nay ${Math.round(tempC)}°, thời tiết dễ chịu — mặc outfit này thoải mái.`)
  }
  tempScore = Math.max(0, Math.min(50, tempScore))

  // Mùa: 30 điểm.
  const season = currentSeason(date)
  const outfitSeasons = splitList(outfit?.season)
  let seasonScore = 15
  if (outfitSeasons.length === 0) {
    seasonScore = 15
  } else if (outfitSeasons.some((s) => s === season.toLowerCase())) {
    seasonScore = 30
    reasons.push(`Hợp mùa ${season}.`)
  } else {
    seasonScore = 5
    reasons.push(`Outfit này hợp mùa ${outfitSeasons.join('/')} hơn là mùa ${season}.`)
  }

  // Mưa: 20 điểm.
  let rainScore = 20
  const hasOuter = items.some((it) => /khoác|jacket|coat|áo mưa/i.test(itemText(it)))
  if (isRain) {
    rainScore = hasOuter ? 20 : 8
    reasons.push(hasOuter ? 'Có áo khoác — đi mưa đỡ ướt.' : 'Trời có mưa mà outfit này không có áo khoác.')
  } else if (!precipKnown && !mentionsRain) {
    rainScore = 14
    reasons.push('Chưa rõ trời có mưa không — mang theo áo khoác cho chắc.')
  }

  const score = Math.max(0, Math.min(100, Math.round(tempScore + seasonScore + rainScore)))
  return { score, reasons }
}

// Xếp hạng các outfit yêu thích cho hôm nay. Trả về danh sách đã sắp xếp
// (tốt nhất đầu tiên), mỗi phần tử { outfit, weatherScore, everydayScore,
// total, reasons }. Outfit có >= 2 món độc lạ bị loại trừ khi không còn
// lựa chọn nào khác.
export function rankOutfitsToday(favorites = [], wardrobeItems = [], weather = null, date = new Date()) {
  const ranked = (favorites || []).map((outfit) => {
    const w = scoreWeather(outfit, wardrobeItems, weather, date)
    const e = everydayScore(outfit, wardrobeItems)
    const total = w.score === null
      ? e
      : Math.round(w.score * 0.7 + e * 0.3)
    const reasons = [
      'Bạn đã thả ❤️ outfit này.',
      ...w.reasons,
    ]
    if (e >= 100) reasons.push('Không có món độc lạ — mặc đi đâu cũng được.')
    else if (e < 100) reasons.push('Có món độc lạ trong outfit — hợp đi chơi hơn là đi làm.')
    return { outfit, weatherScore: w.score, everydayScore: e, total, reasons }
  })
  const normal = ranked.filter((r) => r.everydayScore >= 50)
  const pool = normal.length ? normal : ranked
  return pool.sort((a, b) => b.total - a.total || b.weatherScore - a.weatherScore)
}

// Chọn 1 outfit cho hôm nay, loại outfit hôm trước (excludeId).
export function pickOutfitToday(favorites = [], wardrobeItems = [], weather = null, excludeId = null, date = new Date()) {
  const ranked = rankOutfitsToday(favorites, wardrobeItems, weather, date)
  if (!ranked.length) return null
  const pick = ranked.find((r) => r.outfit?.id !== excludeId) || ranked[0]
  return { ...pick, ranked }
}

export function todayKey(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export default pickOutfitToday
