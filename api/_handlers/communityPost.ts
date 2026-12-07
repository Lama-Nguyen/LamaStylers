import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { logWarn } from '../_lib/logger.js';

// communityPost — tạo bài cộng đồng từ 1 outfit của chính user.
// Body: { outfitId, title, tags?: string[], items: [{ keyword, category? }] }
// - KHÔNG cho dán link tự do: mỗi item chỉ có keyword (+ category) để dựng
//   link /api/go?market=shopee&q=keyword; keyword chứa http://, https://,
//   www. hoặc "://" bị từ chối. Link affiliate thật chỉ nằm trong env
//   AFFILIATE_SHOPEE_TEMPLATE / AFFILIATE_LAZADA_TEMPLATE (xem api/go.ts).
// - Ảnh đăng lên: client đã xóa EXIF trước khi upload; server chỉ lưu URL
//   của outfit, không lưu metadata ảnh.
// - Kiểm duyệt tự động ở server: title rỗng → lỗi 400; title quá dài
//   (>120 ký tự) hoặc chứa từ khóa tục/rác → bài vẫn lưu với
//   status='rejected'; còn lại status='approved'. (Không dùng 'pending'
//   vì kiểm duyệt tự động đã quyết định ngay lúc tạo.)
// - Response LUÔN kèm ghi chú affiliate "Bài có liên kết tiếp thị" —
//   client không được tắt ghi chú này.

export const AFFILIATE_NOTE = 'Bài có liên kết tiếp thị'

const BANNED_WORDS = [
  'sex', 'porn', 'xxx', 'casino', 'cờ bạc', 'cá độ', 'vay tiền', 'vay tien',
  'lừa đảo', 'lua dao', 'địt', 'dit', 'đéo', 'deo', 'lồn', 'lon', 'cặc', 'cac',
  'buồi', 'buoi', 'dcm', 'fuck', 'shit', 'bán dâm', 'ban dam', 'ma túy', 'ma tuy',
]

function containsBanned(text: string): boolean {
  const lower = String(text || '').toLowerCase()
  return BANNED_WORDS.some((w: string) => lower.includes(w))
}

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { outfitId, title, tags, items } = request.data || {}

  if (!outfitId || typeof outfitId !== 'string') {
    throw new HttpsError('invalid-argument', 'Thiếu outfitId')
  }
  if (typeof title !== 'string' || title.trim().length === 0) {
    throw new HttpsError('invalid-argument', 'Tiêu đề bài viết không được để trống')
  }
  const cleanTitle = title.trim()
  if (!Array.isArray(items) || items.length === 0 || items.length > 10) {
    throw new HttpsError('invalid-argument', 'Bài viết cần 1–10 món đồ (items)')
  }
  const cleanItems: { keyword: string; category: string | null }[] = []
  for (const it of items) {
    const keyword = typeof it?.keyword === 'string' ? it.keyword.trim() : ''
    if (!keyword || keyword.length > 80) {
      throw new HttpsError('invalid-argument', 'Mỗi món cần keyword (tối đa 80 ký tự)')
    }
    if (/https?:\/\/|www\.|:\/\//i.test(keyword)) {
      throw new HttpsError('invalid-argument', 'Không được dán link tự do — chỉ nhập từ khóa món đồ')
    }
    const category = typeof it?.category === 'string' ? it.category.trim().slice(0, 40) : null
    cleanItems.push({ keyword, category })
  }
  const cleanTags: string[] = Array.isArray(tags)
    ? tags.filter((t: any) => typeof t === 'string' && t.trim()).slice(0, 10).map((t: string) => t.trim().slice(0, 30))
    : []

  // Outfit phải thuộc về chính user (kiểm tra quyền sở hữu ở server).
  const { data: outfit, error: outfitErr } = await supabase
    .from('outfits')
    .select('id, user_id')
    .eq('id', outfitId)
    .eq('user_id', uid)
    .maybeSingle()
  if (outfitErr) throw new HttpsError('internal', 'Không thể kiểm tra outfit lúc này.')
  if (!outfit) throw new HttpsError('not-found', 'Không tìm thấy outfit của bạn')

  const titleText = `${cleanTitle} ${cleanTags.join(' ')}`
  let status = 'approved'
  let moderationReason: string | null = null
  if (cleanTitle.length > 120) {
    status = 'rejected'
    moderationReason = 'title_too_long'
  } else if (containsBanned(titleText)) {
    status = 'rejected'
    moderationReason = 'banned_words'
  }

  const { data: post, error } = await supabase
    .from('community_posts')
    .insert({
      user_id: uid,
      outfit_id: outfitId,
      title: cleanTitle,
      tags: cleanTags,
      status,
    })
    .select('*')
    .single()
  if (error || !post) throw new HttpsError('internal', 'Không thể tạo bài viết lúc này.')
  if (status === 'rejected') {
    logWarn('communityPost', uid, 'Bài bị từ chối bởi kiểm duyệt tự động', { postId: post.id, reason: moderationReason })
  }

  const { error: itemsErr } = await supabase
    .from('community_post_items')
    .insert(cleanItems.map((it: any, i: number) => ({ post_id: post.id, keyword: it.keyword, category: it.category, sort_order: i })))
  if (itemsErr) {
    // Bài đã tạo nhưng items lỗi: xóa bài để không để lại bài rỗng.
    await supabase.from('community_posts').delete().eq('id', post.id).eq('user_id', uid)
    throw new HttpsError('internal', 'Không thể lưu danh sách món đồ lúc này.')
  }

  return {
    post: { ...post, items: cleanItems },
    affiliate_note: AFFILIATE_NOTE,
    affiliate_disclosure: AFFILIATE_NOTE,
    moderation: status === 'rejected' ? { status, reason: moderationReason } : { status },
  }
})

export default handler
