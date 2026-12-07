import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { logWarn } from '../_lib/logger.js';

// communityReport — báo cáo 1 bài. Body: { postId, reason? }
// - Mỗi user chỉ report 1 bài 1 lần (unique post_id + user_id).
// - Đủ 3 reports thì bài tự chuyển status='hidden' (server đếm sau mỗi
//   lần ghi và cập nhật trạng thái). Số đếm reports_count chỉ server
//   cập nhật.

const HIDE_THRESHOLD = 3

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { postId, reason } = request.data || {}
  if (!postId || typeof postId !== 'string') {
    throw new HttpsError('invalid-argument', 'Thiếu postId')
  }
  const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 200) : null

  const { data: post, error } = await supabase
    .from('community_posts')
    .select('id, status')
    .eq('id', postId)
    .maybeSingle()
  if (error) throw new HttpsError('internal', 'Không thể kiểm tra bài viết lúc này.')
  if (!post) throw new HttpsError('not-found', 'Không tìm thấy bài viết')

  const { data: existing } = await supabase
    .from('community_reports')
    .select('id')
    .eq('post_id', postId)
    .eq('user_id', uid)
    .maybeSingle()
  if (existing) {
    const { count } = await supabase
      .from('community_reports')
      .select('id', { count: 'exact', head: true })
      .eq('post_id', postId)
    return { reported: true, already_reported: true, reports_count: count ?? 0, hidden: post.status === 'hidden' }
  }

  const { error: insErr } = await supabase
    .from('community_reports')
    .insert({ post_id: postId, user_id: uid, reason: cleanReason })
  if (insErr) throw new HttpsError('internal', 'Không thể gửi báo cáo lúc này.')

  const { count } = await supabase
    .from('community_reports')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId)
  const reportsCount = count ?? 0
  const hidden = reportsCount >= HIDE_THRESHOLD
  const { error: updErr } = await supabase
    .from('community_posts')
    .update({
      reports_count: reportsCount,
      ...(hidden && post.status !== 'hidden' ? { status: 'hidden' } : {}),
    })
    .eq('id', postId)
  if (updErr) throw new HttpsError('internal', 'Không thể cập nhật bài viết lúc này.')
  if (hidden && post.status !== 'hidden') {
    logWarn('communityReport', uid, 'Bài bị ẩn tự động sau 3 báo cáo', { postId, reportsCount })
  }

  return { reported: true, already_reported: false, reports_count: reportsCount, hidden }
})

export default handler
