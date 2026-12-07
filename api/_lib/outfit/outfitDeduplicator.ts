import { normalizeCategory } from '../clothingCategory.js';

// Đa dạng theo lô (nâng cấp 29/11/2026): deduplicateOutfits chỉ loại outfit
// TRÙNG Y HỆT với outfit cũ; enforceBatchDiversity loại thêm outfit trùng
// lõi với outfit khác TRONG CÙNG LÔ và outfit lạm dụng 1 món đồ.
// - CORE = món thuộc tops/pants/dresses/outerwear/footwear (bỏ phụ kiện/mũ
//   khỏi fingerprint lõi: 2 outfit khác nhau chỉ nhờ đổi túi không tính là đa dạng).
// - Một món đồ tối đa xuất hiện trong 2 outfit của cùng lô (MAX_REUSE_PER_ITEM).
// - Hai outfit cùng (dịp + tông màu chính) mà còn chung món lõi thì chỉ giữ 1.
const CORE_CATEGORIES = new Set(['tops', 'pants', 'dresses', 'outerwear', 'footwear'])
const MAX_REUSE_PER_ITEM = 2

function coreFingerprint(itemIds: any, itemsById: any) {
  if (!Array.isArray(itemIds) || itemIds.length === 0) return ''
  const core = itemIds.filter((id: any) => {
    const it = itemsById?.get ? itemsById.get(id) : itemsById?.[id]
    if (!it) return true // không tra được loại: giữ lại cho an toàn, đừng loại oan
    return CORE_CATEGORIES.has(normalizeCategory(it.category, it.type, it.custom_type) || '')
  })
  return [...core].sort().join('|')
}

function occasionColorSignature(outfit: any, itemsById: any) {
  const ids = outfit.items || outfit.itemIds || []
  const colors = new Set()
  for (const id of ids) {
    const it = itemsById?.get ? itemsById.get(id) : itemsById?.[id]
    const c = typeof it?.color === 'object' ? it.color?.primary : it?.color
    if (c) colors.add(String(c).toLowerCase())
  }
  const occ = Array.isArray(outfit.occasion) ? [...outfit.occasion].sort().join(',') : String(outfit.occasion || '')
  return `${occ}::${[...colors].sort().join(',')}`
}

function enforceBatchDiversity(candidates: any, existingOutfits: any = [], itemsById: any = null) {
  const seenCore = new Set(
    existingOutfits.map((o: any) => coreFingerprint(o.items || o.itemIds || [], itemsById)).filter(Boolean)
  )
  const seenSig = new Set(
    existingOutfits.map((o: any) => occasionColorSignature(o, itemsById)).filter((s: any) => s !== '::')
  )
  const reuseCount: any = {}
  const result = []
  for (const candidate of candidates) {
    const ids = candidate.items || []
    if (!ids.length) continue
    const coreFp = coreFingerprint(ids, itemsById)
    if (coreFp && seenCore.has(coreFp)) continue
    // Món lõi dùng quá 2 lần trong lô → bỏ outfit này (giữ chỗ cho món ít dùng).
    const overused = ids.some((id: any) => (reuseCount[id] || 0) >= MAX_REUSE_PER_ITEM)
    if (overused) continue
    const sig = occasionColorSignature(candidate, itemsById)
    const sharesCore = coreFp && [...result].some((r: any) => {
      const rCore = new Set(coreFingerprint(r.items || [], itemsById).split('|').filter(Boolean))
      return coreFp.split('|').some((id: any) => rCore.has(id))
    })
    if (sig && sig !== '::' && seenSig.has(sig) && sharesCore) continue
    if (coreFp) seenCore.add(coreFp)
    if (sig && sig !== '::') seenSig.add(sig)
    for (const id of ids) reuseCount[id] = (reuseCount[id] || 0) + 1
    result.push(candidate)
  }
  return result
}

function fingerprint(itemIds: any) {
  if (!Array.isArray(itemIds) || itemIds.length === 0) return ''
  return [...itemIds].sort().join('|')
}

function deduplicateOutfits(candidates: any, existingOutfits: any = []) {

  const seen = new Set(
    existingOutfits
      .map((o: any) => fingerprint(o.items || o.itemIds || []))
      .filter(Boolean)
  )

  const result = []
  for (const candidate of candidates) {
    const fp = fingerprint(candidate.items || [])
    if (!fp) {

      continue
    }
    if (seen.has(fp)) {

      continue
    }
    seen.add(fp)
    result.push(candidate)
  }
  return result
}

function summarizeRecentOutfits(recentOutfits: any, limit: any = 10) {
  return recentOutfits
    .slice(0, limit)
    .map((o: any) => ({
      routeName: o.routeName || 'Outfit',
      items: o.items || o.itemIds || [],
    }))
}

// (v3.1.33) Ép cấu trúc outfit 4–5 món: 1 quần/váy + 1–2 áo (được layer
// t-shirt + hoodie/sweater) + 1 giày (nếu có trong tủ). Mũ tối đa 1,
// phụ kiện tối đa 2 — và CHỈ khi user yêu cầu phối thêm (includeExtras).
// Outfit dưới 3 món bị loại (không lưu nửa vời). Giữ nguyên thứ tự món
// AI trả về, chỉ cắt phần thừa ở cuối mỗi nhóm.
function enforceOutfitComposition(candidates: any, itemsById: any, includeExtras = false) {
  const result = []
  for (const outfit of candidates || []) {
    const ids = Array.isArray(outfit?.items) ? [...outfit.items] : []
    // (v3.1.37) Outfit 2 món vẫn giữ — lấp từ tủ đồ cho đủ 4 món ở
    // dưới (trước đây loại luôn, rồi fallback về batch thô lại lọt
    // outfit 2 món ra ngoài). Outfit 1 món thì loại.
    if (ids.length < 2) continue
    const catOf = (id: any) => {
      const it = itemsById?.get ? itemsById.get(id) : itemsById?.[id]
      return normalizeCategory(it?.category, it?.type, it?.custom_type) || ''
    }
    const buckets: any = { tops: [], pants: [], dresses: [], outerwear: [], footwear: [], headwear: [], accessories: [], other: [] }
    for (const id of ids) {
      const c = catOf(id)
      ;(buckets[c] || buckets.other).push(id)
    }
    const kept: any[] = []
    const take = (arr: any[], n: number) => kept.push(...arr.slice(0, n))
    // Lõi: 1 quần/váy (ưu tiên pants, rồi dresses), 1–2 áo.
    take(buckets.pants, 1)
    if (kept.length === 0) take(buckets.dresses, 1)
    take(buckets.tops, 2)
    if (kept.filter((id: any) => ['tops', 'dresses', 'outerwear'].includes(catOf(id))).length === 0) take(buckets.outerwear, 1)
    take(buckets.footwear, 1)
    // Mũ + phụ kiện chỉ khi user yêu cầu phối thêm.
    if (includeExtras) {
      take(buckets.headwear, 1)
      take(buckets.accessories, 2)
    }
    // Chưa đủ 3 món (vd. AI chỉ trả áo+quần): giữ lại món thừa của AI
    // theo thứ tự gốc cho đủ 3 — không loại oan outfit hợp lệ.
    if (kept.length < 3) {
      for (const id of ids) {
        if (kept.length >= 3) break
        if (!kept.includes(id)) kept.push(id)
      }
    }
    // Lấp đủ 4 món bằng món lõi còn lại (không dùng phụ kiện/mũ để lấp
    // khi user không yêu cầu).
    if (kept.length < 4) {
      const rest = [...buckets.outerwear, ...buckets.dresses, ...buckets.tops, ...buckets.pants, ...buckets.footwear]
        .filter((id: any) => !kept.includes(id))
      take(rest, 4 - kept.length)
    }
    // (v3.1.36) Tủ không có giày thì outfit lõi tối đa 3 món (1 quần +
    // 2 áo) — lấp món thứ 4 bằng phụ kiện/mũ AI đã trả để vẫn đủ 4 món
    // như user yêu cầu. Khi tủ có giày thì không lấp kiểu này (quy tắc
    // "phụ kiện/mũ chỉ khi user yêu cầu" vẫn giữ).
    if (kept.length < 4) {
      const wardrobeVals = itemsById?.values ? [...itemsById.values()] : Object.values(itemsById || {})
      const wardrobeHasFootwear = wardrobeVals.some(
        (it: any) => normalizeCategory(it?.category, it?.type, it?.custom_type) === 'footwear',
      )
      if (!wardrobeHasFootwear) {
        const extras = [...buckets.accessories, ...buckets.headwear]
          .filter((id: any) => !kept.includes(id))
        take(extras, 4 - kept.length)
      }
    }
    // (v3.1.37) AI có thể trả outfit thiếu món (vd. lite chỉ trả 2 món)
    // — lấp từ TỦ ĐỒ cho đủ 4 món, giữ giới hạn 1 quần / 2 áo / 1 giày.
    // Mũ + phụ kiện từ tủ chỉ khi user yêu cầu, hoặc tủ không có giày.
    if (kept.length < 4) {
      const catCount = (cat: string) => kept.filter((id: any) => catOf(id) === cat).length
      const wardrobeIds = itemsById?.keys ? [...itemsById.keys()] : Object.keys(itemsById || {})
      const byCat = (cat: string) => wardrobeIds.filter((id: any) => catOf(id) === cat && !kept.includes(id))
      const caps: any = { footwear: 1, outerwear: 1, tops: 2, pants: 1, dresses: 1 }
      for (const cat of ['footwear', 'outerwear', 'tops', 'pants', 'dresses']) {
        if (kept.length >= 4) break
        const room = caps[cat] - catCount(cat)
        if (room > 0) take(byCat(cat), Math.min(room, 4 - kept.length))
      }
      if (kept.length < 4) {
        const wardrobeVals = itemsById?.values ? [...itemsById.values()] : Object.values(itemsById || {})
        const wardrobeHasFootwear = wardrobeVals.some(
          (it: any) => normalizeCategory(it?.category, it?.type, it?.custom_type) === 'footwear',
        )
        if (includeExtras || !wardrobeHasFootwear) {
          const hatRoom = 1 - catCount('headwear')
          const accRoom = (includeExtras ? 2 : 1) - catCount('accessories')
          if (kept.length < 4 && accRoom > 0) take(byCat('accessories'), Math.min(accRoom, 4 - kept.length))
          if (kept.length < 4 && hatRoom > 0) take(byCat('headwear'), Math.min(hatRoom, 4 - kept.length))
        }
      }
    }
    const finalIds = kept.slice(0, 5)
    if (finalIds.length < 3) continue
    result.push({ ...outfit, items: finalIds })
  }
  return result
}

// (v3.1.38) Lấp đủ lô 3 outfit khi AI trả các outfit trùng bộ món:
// dedupe giữ đúng 1 (đúng — trùng y hệt bộ món là outfit lặp), nhưng
// lô chỉ còn 1 thì thiếu so với thiết kế "đúng 3 outfit". Lấy TÊN của
// các outfit AI bị loại (tên vẫn hay) và gán cho tổ hợp món MỚI phối
// từ tủ đồ — bộ món khác hẳn, không trùng outfit đã có hay outfit
// đã giữ. Không dùng khi đã đủ 3.
function topUpOutfitsWithWardrobeCombos(kept: any, dropped: any, itemsById: any, existingOutfits: any = [], includeExtras = false, target = 3) {
  const result = [...(kept || [])]
  if (result.length >= target || !(dropped || []).length) return result
  const entries = itemsById?.entries ? [...itemsById.entries()] : Object.entries(itemsById || {})
  const catOfVal = (it: any) => normalizeCategory(it?.category, it?.type, it?.custom_type) || ''
  const idsByCat = (cat: string) => entries.filter(([, it]: any) => catOfVal(it) === cat).map(([id]: any) => id)
  const pants = [...idsByCat('pants'), ...idsByCat('dresses')]
  const tops = idsByCat('tops')
  const outerwear = idsByCat('outerwear')
  const footwear = idsByCat('footwear')
  const accessories = idsByCat('accessories')
  const headwear = idsByCat('headwear')
  // Món lấp: giày trước; phụ kiện/mũ chỉ khi user yêu cầu hoặc tủ
  // không có giày (quy tắc v3.1.36).
  const extras = [...footwear, ...((footwear.length === 0 || includeExtras) ? [...accessories, ...headwear] : [])]
  const usedFp = new Set([
    ...(existingOutfits || []).map((o: any) => fingerprint(o.items || o.itemIds || [])).filter(Boolean),
    ...result.map((o: any) => fingerprint(o.items || [])).filter(Boolean),
  ])
  const usage: any = {}
  for (const o of result) for (const id of (o.items || [])) usage[id] = (usage[id] || 0) + 1

  // Tìm 1 tổ hợp 4 món chưa từng có, ưu tiên món ít dùng trong lô
  // (tối đa 2 lần/outfit — quy tắc đa dạng); lượt 2 nới lỏng để tủ
  // nhỏ vẫn lấp đủ 3 outfit (chỉ còn ràng buộc bộ món phải mới).
  const findCombo = (maxReuse: number) => {
    const ok = (combo: any) => {
      if (!combo || combo.length < 4) return null
      if (new Set(combo).size !== combo.length) return null
      if (usedFp.has(fingerprint(combo))) return null
      if (combo.some((id: any) => (usage[id] || 0) >= maxReuse)) return null
      return combo
    }
    // Dạng chính: 1 quần/váy + 2 áo + 1 món lấp.
    for (const p of pants) {
      for (let i = 0; i < tops.length; i++) {
        for (let j = i + 1; j < tops.length; j++) {
          for (const e of extras) {
            const c = ok([p, tops[i], tops[j], e])
            if (c) return c
          }
        }
      }
    }
    // Tủ ít áo: 1 quần + 1 áo + 2 món lấp.
    for (const p of pants) {
      for (const t of tops) {
        for (let i = 0; i < extras.length; i++) {
          for (let j = i + 1; j < extras.length; j++) {
            const c = ok([p, t, extras[i], extras[j]])
            if (c) return c
          }
        }
      }
    }
    // Tủ không có quần/váy: 2 áo (+áo khoác) + 2 món lấp.
    const topPool = [...tops, ...outerwear]
    for (let i = 0; i < topPool.length; i++) {
      for (let j = i + 1; j < topPool.length; j++) {
        for (let a = 0; a < extras.length; a++) {
          for (let b = a + 1; b < extras.length; b++) {
            const c = ok([topPool[i], topPool[j], extras[a], extras[b]])
            if (c) return c
          }
        }
      }
    }
    return null
  }
  const accept = (combo: any) => {
    usedFp.add(fingerprint(combo))
    for (const id of combo) usage[id] = (usage[id] || 0) + 1
  }

  for (const candidate of dropped) {
    if (result.length >= target) break
    const combo = findCombo(MAX_REUSE_PER_ITEM) || findCombo(target + 1)
    if (!combo) continue
    accept(combo)
    result.push({ ...candidate, items: combo })
  }
  return result
}

export { deduplicateOutfits, enforceBatchDiversity, summarizeRecentOutfits, fingerprint, MAX_REUSE_PER_ITEM, enforceOutfitComposition, topUpOutfitsWithWardrobeCombos };
