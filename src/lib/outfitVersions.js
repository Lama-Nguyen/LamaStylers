// Nhóm outfit theo gốc (root_outfit_id) — mỗi lần "Chỉnh sửa outfit"
// lưu thành 1 phiên bản mới (version_number +1) nhưng vẫn là cùng 1
// outfit. Trang Phối đồ chỉ hiện phiên bản MỚI NHẤT của mỗi gốc, kèm
// số phiên bản — trước đây mọi phiên bản hiện thành thẻ riêng nên user
// thấy nhiều outfit "trùng nhau chỉ đổi mỗi tên".
//
// groupOutfitsByRoot(outfits) → [{ outfit, versionCount }] — outfit là
// phiên bản mới nhất (version_number cao nhất, rồi created_at mới nhất),
// sắp xếp theo created_at của phiên bản mới nhất (mới nhất lên đầu).
export function groupOutfitsByRoot(outfits = []) {
  const byRoot = new Map()
  for (const o of outfits || []) {
    if (!o || typeof o !== 'object') continue
    const key = o.rootOutfitId || o.root_outfit_id || o.id
    const cur = byRoot.get(key)
    const v = (x) => Number(x?.versionNumber ?? x?.version_number ?? 1) || 1
    const t = (x) => String(x?.createdAt ?? x?.created_at ?? '')
    if (!cur) {
      byRoot.set(key, { outfit: o, versionCount: 1, bestV: v(o), bestT: t(o) })
    } else {
      cur.versionCount += 1
      if (v(o) > cur.bestV || (v(o) === cur.bestV && t(o) > cur.bestT)) {
        cur.outfit = o
        cur.bestV = v(o)
        cur.bestT = t(o)
      }
    }
  }
  return [...byRoot.values()]
    .sort((a, b) => (b.bestT || '').localeCompare(a.bestT || ''))
    .map(({ outfit, versionCount }) => ({ outfit, versionCount }))
}

export default groupOutfitsByRoot
