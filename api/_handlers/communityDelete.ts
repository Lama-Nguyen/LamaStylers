import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';

// communityDelete — tác giả tự xoá bài của mình. Body: { postId }
// - Chỉ chủ bài mới xoá được (kiểm tra user_id + RLS policy
//   community_posts_delete_own đã có từ 05_community.sql).
// - Các bảng con (items, likes, saves, comments, reports) đều
//   on delete cascade nên xoá 1 dòng posts là sạch.
// - (v3.1.16) Trước đây tính năng này chưa hề có ở cả 3 lớp (UI/API/
//   service) nên Tyler đăng bài xong không tự xoá được.

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { postId } = request.data || {}
  if (!postId || typeof postId !== 'string') {
    throw new HttpsError('invalid-argument', 'Thiếu postId')
  }

  const { data: post, error } = await supabase
    .from('community_posts')
    .select('id, user_id')
    .eq('id', postId)
    .maybeSingle()
  if (error) throw new HttpsError('internal', 'Không thể kiểm tra bài viết lúc này.')
  if (!post) throw new HttpsError('not-found', 'Không tìm thấy bài viết')
  if (post.user_id !== uid) {
    throw new HttpsError('permission-denied', 'Chỉ tác giả mới xoá được bài này')
  }

  const { error: delErr } = await supabase
    .from('community_posts')
    .delete()
    .eq('id', postId)
    .eq('user_id', uid)
  if (delErr) throw new HttpsError('internal', 'Không thể xoá bài lúc này.')

  return { deleted: true, postId }
})

export default handler
