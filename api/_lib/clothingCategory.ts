// (Bản sao ESM của vercel/functions/lib/clothingCategory.js — sửa cả hai nơi.)
// Danh mục chuẩn mà form giao diện (CategoryClothingForm) hỗ trợ.
// Nâng cấp 29/11/2026 (Vercel/Supabase): thêm 2 nhóm lớn 'dresses' (Đầm/Váy)
// và 'outerwear' (Áo khoác ngoài) — trước đây váy/đầm bị gộp vào 'pants',
// áo khoác/blazer bị gộp vào 'tops' nên AI và form đều phân loại sai.
// TƯƠNG THÍCH NGƯỢC: đồ cũ đã lưu category 'pants'/'tops' KHÔNG bị viết lại
// trong DB; chỉ khi phân tích lại / nhập mới thì type 'Váy'/'Đầm'/'Áo khoác'
// mới map sang nhóm mới (xem normalizeCategory bên dưới).
const CATEGORIES = ['tops', 'pants', 'dresses', 'outerwear', 'footwear', 'accessories', 'headwear']

// Gốc lỗi cũ: prompt bảo AI trả "shoes" nhưng form chỉ hiểu "footwear", còn khi
// AI không trả gì thì mặc định "tops" → giày/quần/mũ/phụ kiện đều bị coi là áo.
const SYNONYMS: Record<string, string[]> = {
  tops: ['top', 'tops', 'shirt', 'tee', 'tshirt', 't-shirt', 'hoodie', 'sweater', 'cardigan', 'polo', 'áo'],
  pants: ['pant', 'pants', 'bottom', 'bottoms', 'trouser', 'trousers', 'jeans', 'jean', 'short', 'shorts', 'jogger', 'legging', 'quần'],
  dresses: ['dress', 'dresses', 'đầm', 'dam', 'váy', 'vay', 'skirt', 'skirts', 'gown', 'frock', 'áo dài', 'ao dai'],
  outerwear: ['jacket', 'coat', 'blazer', 'trench', 'parka', 'puffer', 'overcoat', 'áo khoác', 'ao khoac', 'khoác', 'khoac', 'bomber', 'windbreaker', 'raincoat'],
  footwear: ['shoe', 'shoes', 'footwear', 'sneaker', 'sneakers', 'boot', 'boots', 'sandal', 'sandals', 'slipper', 'slippers', 'loafer', 'heels', 'giày', 'dép'],
  accessories: ['accessory', 'accessories', 'bag', 'backpack', 'belt', 'watch', 'glasses', 'sunglasses', 'necklace', 'bracelet', 'ring', 'scarf', 'phụ kiện', 'túi', 'balo', 'kính', 'thắt lưng', 'khăn', 'đồng hồ', 'dây chuyền', 'vòng'],
  headwear: ['hat', 'hats', 'cap', 'caps', 'headwear', 'beanie', 'beret', 'fedora', 'mũ', 'nón', 'tóc giả', 'toc gia', 'wig'],
}

function matchIn(text: any) {
  const t = String(text || '').toLowerCase().trim()
  if (!t) return null
  // Ưu tiên khớp nguyên từ trước, rồi mới khớp chứa — thứ tự footwear/headwear
  // đứng trước tops/pants để "cap"/"shoe" không bị nuốt bởi từ ngắn hơn.
  // dresses/outerwear đứng trước pants/tops để "váy"/"áo khoác" không bị
  // nuốt bởi "quần"/"áo" (vd. "áo khoác" chứa "áo" nhưng phải là outerwear).
  const order = ['footwear', 'headwear', 'dresses', 'outerwear', 'accessories', 'pants', 'tops']
  for (const cat of order) if (SYNONYMS[cat].includes(t)) return cat
  for (const cat of order) if (SYNONYMS[cat].some((w: any) => (w.length >= 3 && t.includes(w)) || t.startsWith(w + ' '))) return cat
  return null
}

// Trả về một trong CATEGORIES, hoặc null nếu không nhận ra (để giao diện hỏi người dùng
// thay vì âm thầm gán "tops").
// Tương thích ngược + sửa phân loại cũ: nếu category là nhóm chung chung
// ('tops'/'pants') nhưng type/custom_type chỉ rõ là đầm/váy/áo khoác thì ưu
// tiên type (vd. AI trả category='pants', type='Váy' → 'dresses'). Đồ cũ đã
// lưu trong DB không bị động vào — chỉ lần phân tích/nhập mới áp dụng.
function normalizeCategory(category: any, type: any, customType: any) {
  const c = String(category || '').toLowerCase().trim()
  if (CATEGORIES.includes(c) && c !== 'tops' && c !== 'pants') return c
  // 'tops'/'pants' là nhóm chung chung: type cụ thể được quyền tinh chỉnh
  // (vd. category='pants' + type='Váy' → 'dresses').
  if (CATEGORIES.includes(c)) {
    const refined = matchIn(type) || matchIn(customType)
    return refined || c
  }
  // Category không thuộc CATEGORIES nhưng là đồng nghĩa rõ ràng (vd. 'shoes'):
  // khớp synonym của CATEGORY trước — type chỉ là gợi ý phụ, không được
  // ghi đè (trước đây type 'Áo thun' mặc định đã nuốt mất 'shoes' → 'tops').
  return matchIn(category) || matchIn(type) || matchIn(customType) || null
}


const CATEGORY_LABELS = {
  tops: 'Áo', pants: 'Quần', dresses: 'Đầm/Váy', outerwear: 'Áo khoác', footwear: 'Giày/Dép', accessories: 'Phụ kiện', headwear: 'Mũ/Nón',
}

export { CATEGORIES, normalizeCategory, CATEGORY_LABELS };
