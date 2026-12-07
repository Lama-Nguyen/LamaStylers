import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { SOFT_DELETE_RETENTION_DAYS } from '../_lib/constants.js';

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { itemId } = request.data
  if (!itemId) throw new HttpsError('invalid-argument', 'Missing itemId')

  // Chỉ tìm item thuộc về user này — sai owner hay không tồn tại đều 404
  // (giữ nguyên contract cũ, không lộ item của user khác).
  const { data: item, error } = await supabase
    .from('clothing_items')
    .select('id')
    .eq('id', itemId)
    .eq('user_id', uid)
    .single()
  if (error || !item) throw new HttpsError('not-found', 'Item not found')

  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + SOFT_DELETE_RETENTION_DAYS)

  const { error: updateError } = await supabase
    .from('clothing_items')
    .update({
      deleted_at: new Date().toISOString(),
      expires_at: expiresAt.toISOString(),
    })
    .eq('id', itemId)
    .eq('user_id', uid)
  if (updateError) throw new HttpsError('internal', 'Không thể xoá item lúc này.')

  return { success: true, itemId, recoveryDeadline: expiresAt.toISOString() }
})
export default handler
