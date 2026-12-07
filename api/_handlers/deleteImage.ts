import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { deleteImage, deleteImages } from '../_lib/cloudinary.js';

const vercelHandler = withAuth(async (request: any) => {
  const { publicId, publicIds } = request.data
  const uid = request.auth.uid

  if (!publicId && (!Array.isArray(publicIds) || publicIds.length === 0)) {
    throw new HttpsError('invalid-argument', 'Thiếu publicId hoặc publicIds')
  }

  const allIds = publicId ? [publicId] : publicIds

  const isClothingId = (id: any) => typeof id === 'string' && id.startsWith(`lama_stylers/${uid}/`)
  const isAvatarId = (id: any) => id === `avatars/${uid}`
  const validPattern = (id: any) => isClothingId(id) || isAvatarId(id)

  const invalidId = allIds.find((id: any) => !validPattern(id))
  if (invalidId) {
    console.warn(`[deleteImage] Permission denied: user ${uid} tried public_id với pattern sai: ${invalidId}`)
    throw new HttpsError('permission-denied', 'Không có quyền xoá ảnh này')
  }

  const clothingIds = allIds.filter(isClothingId)
  if (clothingIds.length > 0) {
    try {
      // Layer 2: verify public_id thuộc về user (đọc image_public_id của
      // toàn bộ clothing_items của user). Lỗi verify là non-fatal: fallback
      // về Layer 1 (pattern check ở trên) như logic cũ.
      const { data: rows, error } = await supabase
        .from('clothing_items')
        .select('image_public_id')
        .eq('user_id', uid)
      if (error) throw error

      const ownedIds = new Set(
        (rows || []).map((row: any) => row.image_public_id).filter(Boolean)
      )

      const notOwned = clothingIds.filter((id: any) => !ownedIds.has(id))
      if (notOwned.length > 0) {
        console.warn(
          `[deleteImage] Supabase verify thất bại: user ${uid} — ` +
          `${notOwned.length} public_id không khớp document nào: ${notOwned.join(', ')}`
        )
        throw new HttpsError('permission-denied', 'Ảnh không tồn tại hoặc không thuộc về bạn')
      }
    } catch (e: any) {

      if (e instanceof HttpsError) throw e

      console.error('[deleteImage] Supabase verify error (non-fatal, fallback to Layer 1 only):', e.message)
    }
  }

  try {
    if (publicIds) {
      const result = await deleteImages(publicIds)
      return { success: true, deleted: result.deleted }
    }
    const result = await deleteImage(publicId)
    return { success: true, result: result.result }
  } catch (e: any) {

    console.error('deleteImage error:', e)
    throw new HttpsError('internal', 'Không thể xoá ảnh lúc này.')
  }
})


export default vercelHandler
