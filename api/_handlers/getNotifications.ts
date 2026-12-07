import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';

// Supabase row (snake_case) -> client shape (camelCase, như notificationService).
function toClientNotification(row: any) {
  return {
    ...row,
    userId: row.user_id,
    isRead: row.is_read,
    createdAt: row.created_at,
  }
}

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const limit = Math.min(50, Math.max(1, parseInt(request.data.limit) || 15))
  // Cursor-based thay vì page number — client truyền lại createdAt (dạng
  // millis) của notification cuối cùng đã nhận để lấy trang kế tiếp;
  // bỏ trống để lấy trang đầu. Supabase: created_at < cursor (order desc).
  const lastCreatedAtMs = request.data.lastCreatedAt != null
    ? Number(request.data.lastCreatedAt)
    : null
  const cursorIso = lastCreatedAtMs !== null && Number.isFinite(lastCreatedAtMs) && !Number.isNaN(new Date(lastCreatedAtMs).getTime())
    ? new Date(lastCreatedAtMs).toISOString()
    : null

  const countQuery = supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', uid)

  let notifQuery = supabase
    .from('notifications')
    .select('*')
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
  if (cursorIso) notifQuery = notifQuery.lt('created_at', cursorIso)
  notifQuery = notifQuery.limit(limit)

  const [{ count, error: countError }, { data: rows, error: docsError }] = await Promise.all([
    countQuery,
    notifQuery,
  ])
  if (countError) throw new HttpsError('internal', 'Không thể tải thông báo lúc này.')
  if (docsError) throw new HttpsError('internal', 'Không thể tải thông báo lúc này.')

  const total = count ?? 0
  const notifications = (rows || []).map(toClientNotification)
  const lastItem = notifications[notifications.length - 1]

  return {
    notifications,
    pagination: {
      limit,
      total,
      hasNext: notifications.length === limit,
      nextCursor: lastItem?.created_at ? new Date(lastItem.created_at).getTime() : null,
    },
  }
})
export default handler
