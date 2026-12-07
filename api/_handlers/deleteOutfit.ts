import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';

// deleteOutfit — chủ outfit tự xoá outfit của mình (v3.1.31).
// - outfit_feedback có on delete cascade nên xoá outfit là sạch vote.
// - community_posts.outfit_id là on delete set null nên bài đăng giữ lại,
//   chỉ mất liên kết tới outfit.
// - Trước đây app chưa hề có nút xoá outfit: outfit tạo nhầm/test không
//   dọn được.

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { outfitId } = request.data || {}
  if (!outfitId || typeof outfitId !== 'string') {
    throw new HttpsError('invalid-argument', 'Thiếu outfitId')
  }

  const { data: outfit, error } = await supabase
    .from('outfits')
    .select('id, user_id')
    .eq('id', outfitId)
    .maybeSingle()
  if (error) throw new HttpsError('internal', 'Không thể kiểm tra outfit lúc này.')
  if (!outfit) throw new HttpsError('not-found', 'Không tìm thấy outfit')
  if (outfit.user_id !== uid) {
    throw new HttpsError('permission-denied', 'Chỉ chủ outfit mới xoá được')
  }

  const { error: delErr } = await supabase
    .from('outfits')
    .delete()
    .eq('id', outfitId)
    .eq('user_id', uid)
  if (delErr) throw new HttpsError('internal', 'Không thể xoá outfit lúc này.')

  return { deleted: true, outfitId }
})

export default handler
