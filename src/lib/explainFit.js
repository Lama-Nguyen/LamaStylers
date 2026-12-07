// Giải thích điểm phù hợp của outfit — vì sao chỉ X% và nên sửa gì.
//
// (v3.1.33) Tyler yêu cầu: mỗi khi tạo outfit phải giải thích RÕ vì sao
// điểm phù hợp chỉ có từng đó, và đề xuất cắt quần áo hay đổi form loại
// quần áo khác. Giải thích hoàn toàn theo quy tắc (rule-based) từ 4 thành
// phần của getOutfitFit — không gọi AI thêm, không tốn lượt.
//
// explainFit(fit, outfit, wardrobeItems) → { lines, suggestions }
// - lines: [{ label, value, text }] — 1 dòng giải thích cho mỗi thành phần
//   dưới 85 (thành phần tốt thì ghi ngắn gọn là ổn).
// - suggestions: [string] — tối đa 2 gợi ý cụ thể, ưu tiên cắt/đổi form.

function catOf(item) {
  return String(item?.category || item?.type || '').toLowerCase()
}

function typeOf(item) {
  return String(item?.type || item?.display_name || '').toLowerCase()
}

function resolveItems(outfit, wardrobeItems = []) {
  const byId = new Map((wardrobeItems || []).map((it) => [it?.id, it]))
  const rawIds = Array.isArray(outfit?.items) ? outfit.items : []
  return rawIds
    .map((it) => (typeof it === 'string' ? byId.get(it) : it))
    .filter((it) => it && typeof it === 'object')
}

export function explainFit(fit, outfit, wardrobeItems = []) {
  const scores = fit?.scores || {}
  const total = fit?.total ?? 0
  const items = resolveItems(outfit, wardrobeItems)
  const lines = []
  const suggestions = []

  const push = (label, value, text) => lines.push({ label, value, text })

  // --- Màu sắc ---
  const color = Number(scores.color)
  if (Number.isFinite(color)) {
    if (color <= 52) push('Màu sắc', color, 'Có từ 4 nhóm màu khác nhau nên tổng thể hơi rối mắt.')
    else if (color <= 68) push('Màu sắc', color, '3 nhóm màu — vẫn mặc được nhưng hơi nhiều tông.')
    else if (color < 85) push('Màu sắc', color, 'Màu sắc khá hài hoà, chỉ thiếu một chút đồng nhất.')
    else push('Màu sắc', color, 'Màu sắc hài hoà, tông chủ đạo rõ ràng.')
  }

  // --- Tỉ lệ ---
  const proportion = Number(scores.proportion)
  if (Number.isFinite(proportion)) {
    const cats = items.map(catOf)
    const hasTop = cats.some((c) => ['tops', 'dresses', 'outerwear'].includes(c) || c.includes('áo') || c.includes('đầm') || c.includes('váy'))
    const hasBottom = cats.some((c) => c === 'pants' || c.includes('quần'))
    const hasShoes = cats.some((c) => c === 'footwear' || c.includes('giày') || c.includes('dép'))
    if (proportion <= 55) push('Tỉ lệ', proportion, 'Outfit mới có 1 món nên chưa thành bộ.')
    else if (proportion <= 62) push('Tỉ lệ', proportion, hasTop && !hasBottom ? 'Có áo mà chưa có quần nên tỉ lệ chưa cân đối.' : !hasTop && hasBottom ? 'Có quần mà chưa có áo nên tỉ lệ chưa cân đối.' : 'Outfit chưa đủ thân trên + thân dưới.')
    else if (proportion < 85) push('Tỉ lệ', proportion, hasShoes ? 'Đủ áo + quần, chỉ thiếu phụ kiện/mũ để hoàn thiện.' : 'Đủ áo + quần nhưng thiếu giày nên tỉ lệ chưa cao.')
    else push('Tỉ lệ', proportion, 'Đủ áo + quần' + (hasShoes ? ' + giày' : '') + ' nên tỉ lệ cân đối.')
  }

  // --- Chất liệu ---
  const material = Number(scores.material)
  if (Number.isFinite(material)) {
    const mats = new Set(items.map((it) => String(it?.material || '').toLowerCase().trim()).filter((m) => m && m !== 'không xác định'))
    if (material <= 58) push('Chất liệu', material, `Có ${mats.size} chất liệu khác nhau nên cảm giác chưa đồng nhất.`)
    else if (material <= 72) push('Chất liệu', material, '3 chất liệu — tạm ổn, vẫn gọn được hơn nữa.')
    else if (material < 85) push('Chất liệu', material, 'Chất liệu khá đồng nhất.')
    else push('Chất liệu', material, 'Chất liệu đồng nhất, hợp nhau.')
  }

  // --- Phong cách ---
  const style = Number(scores.style)
  if (Number.isFinite(style)) {
    if (style <= 55) push('Phong cách', style, 'Mùa/dịp của các món chưa khớp nhau (vd. áo đông phối với dịp hè).')
    else if (style < 85) push('Phong cách', style, 'Mùa/dịp khớp một phần, chưa khớp hết.')
    else push('Phong cách', style, 'Mùa và dịp khớp nhau.')
  }

  // --- Gợi ý cụ thể: cắt / đổi form / thêm món ---
  const colorV = Number(scores.color)
  const propV = Number(scores.proportion)
  const matV = Number(scores.material)
  const styleV = Number(scores.style)
  const cats = items.map(catOf)
  const types = items.map(typeOf)
  const hasShoes = cats.some((c) => c === 'footwear' || c.includes('giày') || c.includes('dép'))
  const hasPants = cats.some((c) => c === 'pants' || c.includes('quần'))
  const hasOversizedTop = items.some((it) => {
    const fit = String(it?.fit || '').toLowerCase()
    return (fit.includes('oversized') || fit.includes('rộng')) && catOf(it) !== 'pants'
  })
  const hasHoodie = types.some((t) => t.includes('hoodie'))
  const occasion = String(outfit?.occasion || '').toLowerCase()

  if (Number.isFinite(propV) && propV < 85 && !hasShoes) {
    suggestions.push('Thêm 1 đôi giày hợp tông — tỉ lệ tăng ngay.')
  }
  if (Number.isFinite(propV) && propV <= 62) {
    suggestions.push(hasPants ? 'Thêm 1 áo trên để hoàn thiện bộ.' : 'Thêm 1 quần để hoàn thiện bộ.')
  }
  if (Number.isFinite(colorV) && colorV <= 68) {
    suggestions.push('Đổi 1 món sang màu trung tính (đen / trắng / be) để tổng thể gọn lại.')
  }
  if (Number.isFinite(matV) && matV <= 58) {
    suggestions.push('Đổi 1 món sang cùng chất liệu với món chính (vd. cotton đi với cotton).')
  }
  if (Number.isFinite(matV) && matV > 58 && matV <= 72) {
    suggestions.push('Gom chất liệu lại — đổi 1 món sang cùng chất liệu với món chính cho gọn hơn.')
  }
  if (Number.isFinite(styleV) && styleV <= 55 && hasOversizedTop) {
    suggestions.push('Đổi form áo oversized sang regular / suông cho hợp dịp hơn.')
  }
  if (Number.isFinite(styleV) && styleV <= 55 && hasPants && !hasOversizedTop) {
    suggestions.push('Cắt ngắn ống quần hoặc xắn gấu 2–3 cm cho gọn form.')
  }
  if (Number.isFinite(styleV) && styleV > 55 && styleV < 85) {
    suggestions.push('Chọn món có cùng mùa/dịp với các món còn lại để phong cách đồng nhất hơn.')
  }
  if (hasHoodie && (occasion.includes('đi làm') || occasion.includes('công sở'))) {
    suggestions.push('Đi làm thì thay hoodie bằng sweater trơn hoặc áo sơ mi sẽ lịch sự hơn.')
  }
  // (v3.1.34) Luôn có gợi ý hành động khi chưa đạt 85: trước đây outfit
  // 78% (chất liệu 70, phong cách 70) không có gợi ý nào nên phần giải
  // thích chỉ có 4 dòng lý do, user không biết sửa gì.
  if (total < 85 && suggestions.length === 0) {
    suggestions.push('Thử đổi 1 món sang màu trung tính hoặc thêm 1 đôi giày hợp tông để tăng điểm.')
  }
  if (total >= 85 && suggestions.length === 0) {
    suggestions.push('Outfit đã ổn — không cần sửa gì thêm.')
  }

  return { lines, suggestions: suggestions.slice(0, 2) }
}

export default explainFit
