import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';

// Supabase row (snake_case) -> client shape (camelCase, như wardrobeService).
// createdAt giữ ISO string, khớp pattern notificationService (createdAt: d.created_at).
function toClientItem(row: any) {
  return {
    ...row,
    userId: row.user_id,
    imageUrl: row.image_url,
    imagePublicId: row.image_public_id,
    storagePath: row.storage_path,
    displayName: row.display_name,
    customType: row.custom_type,
    analysisType: row.analysis_type,
    enhancedMetadata: row.enhanced_metadata,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    expiresAt: row.expires_at,
  }
}

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const limit = Math.min(100, Math.max(1, parseInt(request.data.limit) || 20))
  // Cursor-based thay vì page number — client truyền lại createdAt (dạng
  // millis) của item cuối cùng đã nhận ở trang trước để lấy trang kế tiếp;
  // bỏ trống để lấy trang đầu. Supabase: created_at < cursor (order desc).
  const lastCreatedAtMs = request.data.lastCreatedAt != null
    ? Number(request.data.lastCreatedAt)
    : null
  const cursorIso = lastCreatedAtMs !== null && Number.isFinite(lastCreatedAtMs) && !Number.isNaN(new Date(lastCreatedAtMs).getTime())
    ? new Date(lastCreatedAtMs).toISOString()
    : null

  const countQuery = supabase
    .from('clothing_items')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', uid)
    .is('deleted_at', null)

  let itemsQuery = supabase
    .from('clothing_items')
    .select('*')
    .eq('user_id', uid)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  if (cursorIso) itemsQuery = itemsQuery.lt('created_at', cursorIso)
  itemsQuery = itemsQuery.limit(limit)

  const [{ count, error: countError }, { data: rows, error: itemsError }] = await Promise.all([
    countQuery,
    itemsQuery,
  ])
  if (countError) throw new HttpsError('internal', 'Không thể tải tủ đồ lúc này.')
  if (itemsError) throw new HttpsError('internal', 'Không thể tải tủ đồ lúc này.')

  const total = count ?? 0
  const items = (rows || []).map(toClientItem)
  const lastItem = items[items.length - 1]

  return {
    items,
    pagination: {
      limit,
      total,
      hasNext: items.length === limit,
      // Cursor để client truyền vào lastCreatedAt cho lần gọi kế tiếp
      nextCursor: lastItem?.created_at ? new Date(lastItem.created_at).getTime() : null,
    },
  }
})
export default handler
