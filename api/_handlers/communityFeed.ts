import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { AFFILIATE_NOTE } from './communityPost.js';
import { resolvePostImages } from '../_lib/communityImages.js';

// communityFeed — danh sách bài cộng đồng.
// Vì withAuth chỉ nhận POST nên feed cũng gọi bằng POST với body:
//   { filter?: 'latest' | 'featured' | 'saved', cursor?: string, limit?: number }
// - latest: mới nhất trước (mặc định). featured: nhiều like nhất.
//   saved: bài user đã lưu (bắt buộc đăng nhập).
// - cursor: created_at ISO của bài cuối trang trước (phân trang theo
//   created_at, tối đa 20 bài/lần).
// - Chỉ trả bài status='approved' (trừ filter=saved vẫn chỉ bài approved).
// - Kèm items + counts + trạng thái liked/saved của chính user (nếu đăng nhập).
// - Đọc công khai: dùng withAuth({ requireAuth: false }) — khách vãng lai
//   vẫn đọc được bài approved; chỉ filter=saved mới cần đăng nhập.
// - Response luôn kèm ghi chú affiliate "Bài có liên kết tiếp thị".

const PAGE_SIZE = 20

async function loadItems(postIds: string[]): Promise<Record<string, any[]>> {
  if (!postIds.length) return {}
  const { data, error } = await supabase
    .from('community_post_items')
    .select('post_id, keyword, category, sort_order')
    .in('post_id', postIds)
    .order('sort_order', { ascending: true })
  if (error) return {}
  const map: Record<string, any[]> = {}
  for (const row of data || []) {
    if (!map[row.post_id]) map[row.post_id] = []
    map[row.post_id].push({ keyword: row.keyword, category: row.category })
  }
  return map
}

const handler = withAuth(async (request: any) => {
  const uid = request.auth?.uid || null
  const { filter = 'latest', cursor, limit } = request.data || {}
  const pageSize = Math.max(1, Math.min(Number(limit) || PAGE_SIZE, PAGE_SIZE))

  if (filter === 'saved' && !uid) {
    throw new HttpsError('unauthenticated', 'Cần đăng nhập để xem bài đã lưu')
  }
  if (!['latest', 'featured', 'saved'].includes(filter)) {
    throw new HttpsError('invalid-argument', 'filter không hợp lệ (latest | featured | saved)')
  }

  let postIds: string[] | null = null
  if (filter === 'saved') {
    const { data: saved, error: savedErr } = await supabase
      .from('community_saves')
      .select('post_id')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(200)
    if (savedErr) throw new HttpsError('internal', 'Không thể tải bài đã lưu lúc này.')
    postIds = (saved || []).map((r: any) => r.post_id)
    if (!postIds.length) return { posts: [], nextCursor: null, affiliate_note: AFFILIATE_NOTE }
  }

  let query = supabase
    .from('community_posts')
    .select('id, user_id, outfit_id, title, tags, status, likes_count, saves_count, reports_count, comments_count, created_at, updated_at')
    .eq('status', 'approved')
  if (postIds) query = query.in('id', postIds)
  if (filter === 'featured') {
    query = query.order('likes_count', { ascending: false }).order('created_at', { ascending: false })
  } else {
    query = query.order('created_at', { ascending: false })
  }
  if (cursor && typeof cursor === 'string') {
    query = query.lt('created_at', cursor)
  }
  query = query.limit(pageSize + 1)
  const { data: rows, error } = await query
  if (error) throw new HttpsError('internal', 'Không thể tải bảng tin lúc này.')
  const page = (rows || []).slice(0, pageSize)
  const hasMore = (rows || []).length > pageSize
  const nextCursor = hasMore ? page[page.length - 1].created_at : null

  const ids = page.map((p: any) => p.id)
  const itemsMap = await loadItems(ids)

  // Trạng thái liked/saved của chính user (nếu đăng nhập).
  let likedSet = new Set<string>()
  let savedSet = new Set<string>()
  if (uid && ids.length) {
    const [{ data: likes }, { data: saves }] = await Promise.all([
      supabase.from('community_likes').select('post_id').eq('user_id', uid).in('post_id', ids),
      supabase.from('community_saves').select('post_id').eq('user_id', uid).in('post_id', ids),
    ])
    likedSet = new Set((likes || []).map((r: any) => r.post_id))
    savedSet = new Set((saves || []).map((r: any) => r.post_id))
  }

  // Tên tác giả (hiển thị) + avatar — chỉ lấy name/avatar_url, không lộ email.
  // (v3.1.29) Kèm chiều cao/cân nặng từ profiles.body_measurements để người
  // xem ước được độ vừa của outfit (chỉ hiện khi tác giả đã nhập số đo).
  const authorIds = [...new Set(page.map((p: any) => p.user_id))]
  const authorNames: Record<string, string> = {}
  const authorAvatars: Record<string, string> = {}
  const authorBodies: Record<string, any> = {}
  if (authorIds.length) {
    const { data: profiles } = await supabase.from('profiles').select('id, name, avatar_url, body_measurements').in('id', authorIds)
    for (const pr of profiles || []) {
      authorNames[pr.id] = pr.name || ''
      authorAvatars[pr.id] = (pr as any).avatar_url || ''
      authorBodies[pr.id] = (pr as any).body_measurements || null
    }
  }

  // (v3.1.16) Ảnh cụm outfit: community_posts không có cột ảnh, lấy từ
  // outfits.item_images (đã ghi khi tạo outfit) để khung ảnh không còn trống.
  // (v3.1.40) Outfit cũ (tạo trước khi có cột) hoặc outfit gốc đã bị xóa
  // thì item_images rỗng → bài chỉ còn emoji 👗. Fallback: map
  // outfit.items → ảnh tủ đồ, rồi khớp keyword/category của bài với tủ
  // đồ tác giả (xem api/_lib/communityImages.ts). Outfit nào resolve
  // được bằng ID món đồ thì ghi lại item_images (lazy backfill).
  const outfitIds = [...new Set(page.map((p: any) => p.outfit_id).filter(Boolean))]
  const outfitImages: Record<string, any[]> = {}
  const outfitItemIds: Record<string, string[]> = {}
  if (outfitIds.length) {
    const { data: outfits } = await supabase.from('outfits').select('id, item_images, items').in('id', outfitIds)
    for (const o of outfits || []) {
      outfitImages[o.id] = Array.isArray((o as any).item_images) ? (o as any).item_images : []
      outfitItemIds[o.id] = Array.isArray((o as any).items) ? (o as any).items : []
    }
  }
  const needsFallback = page.filter((p: any) => (outfitImages[p.outfit_id] || []).length === 0)
  if (needsFallback.length) {
    const fallbackAuthorIds = [...new Set(needsFallback.map((p: any) => p.user_id))]
    const { data: wardrobe } = await supabase
      .from('clothing_items')
      .select('id, user_id, type, category, custom_type, image_url')
      .in('user_id', fallbackAuthorIds)
    const byAuthor: Record<string, any[]> = {}
    for (const w of wardrobe || []) {
      if (!byAuthor[w.user_id]) byAuthor[w.user_id] = []
      byAuthor[w.user_id].push(w)
    }
    const backfills: Array<{ id: string; images: string[] }> = []
    for (const p of needsFallback) {
      const authorWardrobe = byAuthor[p.user_id] || []
      const fromIds = (outfitItemIds[p.outfit_id] || [])
        .map((id: string) => authorWardrobe.find((w: any) => w.id === id)?.image_url)
        .filter(Boolean)
        .slice(0, 4)
      outfitImages[p.outfit_id] = resolvePostImages({
        storedImages: [],
        outfitItemIds: outfitItemIds[p.outfit_id] || [],
        postItems: itemsMap[p.id] || [],
        wardrobeItems: authorWardrobe,
      })
      // Chỉ backfill ảnh resolve bằng ID món đồ (khớp chắc chắn);
      // ảnh khớp bằng keyword thì để lần sau tính lại, không ghi
      // ảnh "đoán" vào DB.
      if (fromIds.length && p.outfit_id) backfills.push({ id: p.outfit_id, images: fromIds })
    }
    if (backfills.length) {
      await Promise.allSettled(
        backfills.map((b) => supabase.from('outfits').update({ item_images: b.images }).eq('id', b.id)),
      )
    }
  }

  const posts = page.map((p: any) => ({
    ...p,
    author_name: authorNames[p.user_id] || '',
    author_avatar: authorAvatars[p.user_id] || '',
    author_height: authorBodies[p.user_id]?.height ?? null,
    author_weight: authorBodies[p.user_id]?.weight ?? null,
    itemImages: outfitImages[p.outfit_id] || [],
    items: itemsMap[p.id] || [],
    liked: likedSet.has(p.id),
    saved: savedSet.has(p.id),
    affiliate_note: AFFILIATE_NOTE,
  }))
  return { posts, nextCursor, affiliate_note: AFFILIATE_NOTE }
}, { requireAuth: false })

export default handler
