// communityImages.ts — (v3.1.40) Ảnh cho bài cộng đồng.
// Bài cộng đồng không lưu ảnh riêng: communityFeed đọc outfits.item_images
// (ghi lúc tạo outfit). Outfit cũ tạo trước khi có cột đó, hoặc outfit
// gốc đã bị xóa/cắt khi tạo đợt mới, thì item_images rỗng → UI chỉ còn
// emoji 👗 (đã xảy ra với "Streetwear Phá Cách", 02/12/2026).
// Fallback theo thứ tự, không sửa dữ liệu gốc:
//   1. item_images đã lưu (nếu có).
//   2. Map outfit.items (ID món đồ) → clothing_items.image_url.
//   3. Khớp từng post item (keyword + category) với tủ đồ của tác giả:
//      khớp type trước (vd. "Hoodie"), rồi khớp nhóm category
//      (vd. "Mặt nạ" → Phụ kiện → ảnh mask).
// Trả tối đa 4 ảnh, mỗi ảnh dùng 1 lần.
import { normalizeCategory } from './clothingCategory.js';

export function normalizeText(s: any): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim()
}

function matchWardrobeItem(postItem: any, wardrobeItems: any[], usedItemIds: Set<string>): any | null {
  const candidates = (wardrobeItems || []).filter((w) => w?.image_url && !usedItemIds.has(w.id))
  if (!candidates.length) return null
  const kw = normalizeText(postItem?.keyword)
  const catKey = normalizeCategory(postItem?.category, postItem?.keyword, null)
  // 1. Khớp type chính xác (vd. keyword "Hoodie" ↔ type "Hoodie").
  if (kw) {
    const exact = candidates.find((w) => normalizeText(w.type) === kw)
    if (exact) return exact
    // 2. Type chứa keyword hoặc ngược lại (vd. "Tây" ↔ "Quần tây").
    const partial = candidates.find((w) => {
      const t = normalizeText(w.type)
      return t && (t.includes(kw) || kw.includes(t))
    })
    if (partial) return partial
  }
  // 3. Cùng nhóm category (vd. "Mặt nạ" → Phụ kiện → ảnh mask).
  if (catKey) {
    const byCat = candidates.find((w) => normalizeCategory(w.category, w.type, w.custom_type) === catKey)
    if (byCat) return byCat
  }
  return null
}

export function resolvePostImages(input: {
  storedImages?: any
  outfitItemIds?: any
  postItems?: any
  wardrobeItems?: any
}): string[] {
  const storedImages = Array.isArray(input?.storedImages) ? input.storedImages : []
  const outfitItemIds = Array.isArray(input?.outfitItemIds) ? input.outfitItemIds : []
  const postItems = Array.isArray(input?.postItems) ? input.postItems : []
  const wardrobeItems = Array.isArray(input?.wardrobeItems) ? input.wardrobeItems : []
  const usedUrls = new Set<string>()
  const out: string[] = []
  const push = (url: any) => {
    if (typeof url === 'string' && url && !usedUrls.has(url) && out.length < 4) {
      usedUrls.add(url)
      out.push(url)
    }
  }
  for (const url of storedImages) push(url)
  if (out.length >= 4) return out
  const byId = new Map(wardrobeItems.map((w: any) => [w?.id, w]))
  for (const id of outfitItemIds) push(byId.get(id)?.image_url)
  if (out.length >= 4) return out
  const usedItemIds = new Set<string>()
  for (const item of postItems) {
    const hit = matchWardrobeItem(item, wardrobeItems, usedItemIds)
    if (hit) {
      usedItemIds.add(hit.id)
      push(hit.image_url)
    }
    if (out.length >= 4) break
  }
  return out
}
