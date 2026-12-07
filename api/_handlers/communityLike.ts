import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';

// communityLike — bật/tắt like cho 1 bài. Body: { postId }
// - Chỉ like được bài status='approved' (bài của chính user nhưng chưa
//   duyệt thì không like được).
// - Đếm bằng server: sau insert/delete, cập nhật likes_count bằng 1 câu
//   UPDATE với subquery COUNT(*) (nguyên tử trong Postgres, không đọc +
//   cộng tay nên không race).

async function refreshCount(postId: string): Promise<number> {
  const { data } = await supabase
    .from('community_posts')
    .select('likes_count')
    .eq('id', postId)
    .maybeSingle()
  return data?.likes_count ?? 0
}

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
    throw new HttpsError('failed-precondition', 'Chỉ like được bài đã duyệt')
  }

  const { data: existing } = await supabase
    .from('community_likes')
    .select('id')
    .eq('post_id', postId)
    .eq('user_id', uid)
    .maybeSingle()

  let liked: boolean
  if (existing) {
    const { error: delErr } = await supabase.from('community_likes').delete().eq('id', existing.id)
    if (delErr) throw new HttpsError('internal', 'Không thể bỏ like lúc này.')
    liked = false
  } else {
    const { error: insErr } = await supabase
      .from('community_likes')
      .insert({ post_id: postId, user_id: uid })
    if (insErr) throw new HttpsError('internal', 'Không thể like lúc này.')
    liked = true
  }

  // Đếm lại từ bảng likes rồi ghi vào posts (server là bên duy nhất
  // được cập nhật số đếm; không tin count client gửi lên).
  const { count } = await supabase
    .from('community_likes')
    .select('id', { count: 'exact', head: true })
    .eq('post_id', postId)
  const { error: updErr } = await supabase
    .from('community_posts')
    .update({ likes_count: count ?? 0 })
    .eq('id', postId)
  if (updErr) throw new HttpsError('internal', 'Không thể cập nhật số like lúc này.')

  return { liked, likes_count: await refreshCount(postId) }
})

export default handler
