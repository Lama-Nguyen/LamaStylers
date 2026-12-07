import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';

// communitySave — bật/tắt lưu bài. Body: { postId }
// Chỉ lưu được bài status='approved'. Số đếm saves_count chỉ server cập
// nhật (đếm lại từ bảng community_saves rồi ghi vào posts).

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { postId } = request.data || {}
  if (!postId || typeof postId !== 'string') {
    throw new HttpsError('invalid-argument', 'Thiếu postId')
  }
  const { data: post, error } = await supabase
    .from('community_posts')
    .select('id, status')
    .eq('id', postId)
    .maybeSingle()
  if (error) throw new HttpsError('internal', 'Không thể kiểm tra bài viết lúc này.')
  if (!post) throw new HttpsError('not-found', 'Không tìm thấy bài viết')
  if (post.status !== 'approved') {
    throw new HttpsError('failed-precondition', 'Chỉ lưu được bài đã duyệt')
  }

  const { data: existing } = await supabase
    .from('community_saves')
    .select('id')
    .eq('post_id', postId)
    .eq('user_id', uid)
    .maybeSingle()

  let saved: boolean
  if (existing) {
    const { error: delErr } = await supabase.from('community_saves').delete().eq('id', existing.id)
    if (delErr) throw new HttpsError('internal', 'Không thể bỏ lưu lúc này.')
    saved = false
  } else {
    const { error: insErr } = await supabase
      .from('community_saves')
      .insert({ post_id: postId, user_id: uid })
    if (insErr) throw new HttpsError('internal', 'Không thể lưu bài lúc này.')
    saved = true
  }

  const { count } = await supabase
    .from('community_saves')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId)
  const { error: updErr } = await supabase
    .from('community_posts')
    .update({ saves_count: count ?? 0 })
    .eq('id', postId)
  if (updErr) throw new HttpsError('internal', 'Không thể cập nhật số lượt lưu lúc này.')

  const { data: refreshed } = await supabase
    .from('community_posts')
    .select('saves_count')
    .eq('id', postId)
    .maybeSingle()
  return { saved, saves_count: refreshed?.saves_count ?? 0 }
})

export default handler
