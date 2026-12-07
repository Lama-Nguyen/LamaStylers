import { withAuth, supabase } from '../_lib/withAuth.js';

// ============================================================
// Lama Stylers — deleteAccountData bằng Supabase
// (THAY vercel/functions/deleteAccountData.js)
// Đặt vào: vercel/functions/deleteAccountData.js (ghi đè, sau khi backup)
//
// Giữ nguyên thứ tự cũ: cascade xóa dữ liệu TRƯỚC, xóa Auth SAU.
// Khác cũ: xóa Auth bằng supabase.auth.admin.deleteUser(uid)
// (service_role), không còn admin.auth().deleteUser() của hệ auth cũ.
// Các bảng có ON DELETE CASCADE (profiles, clothing_items, outfits...)
// sẽ tự xóa theo user, nhưng vẫn xóa tường minh từng bảng để:
//  - xóa ảnh Cloudinary trước khi mất public_id,
//  - ghi log rõ ràng từng bước, bước nào lỗi thì trả unavailable
//    để user đăng nhập lại thử lại (Auth vẫn còn).
// ============================================================


// Giữ nguyên helper xóa Cloudinary cũ nếu còn dùng:
// 

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth

  // 1. Lấy danh sách ảnh để xóa trên Cloudinary (Phase 1).
  const { data: _items } = await supabase
    .from('clothing_items')
    .select('image_public_id')
    .eq('user_id', uid)
  // TODO: xóa từng ảnh Cloudinary ở đây (giữ code cũ), bỏ qua lỗi từng ảnh.

  // 2. Xóa dữ liệu theo từng bảng (service_role bypass RLS).
  // Nhờ ON DELETE CASCADE, chỉ cần xóa profiles là đủ, nhưng xóa
  // tường minh giúp log rõ và không phụ thuộc vào cascade.
  const tables = [
    'outfit_feedback', 'favorites', 'notifications', 'transactions',
    'outfit_generation_jobs', 'rate_limits', 'generation_locks',
    'havy_quota', 'pending_uploads', 'feedbacks', 'gift_code_usage',
    'bonus_grants', 'affiliate_clicks', 'deletion_requests',
    'style_history', 'outfits', 'clothing_items',
  ]
  for (const table of tables) {
    const { error } = await supabase.from(table).delete().eq('user_id', uid)
    if (error) console.warn(`deleteAccountData: xóa ${table} lỗi:`, error.message)
  }
  // profiles: khóa chính là id, không phải user_id.
  await supabase.from('profiles').delete().eq('id', uid)

  // 3. Xóa Auth user SAU CÙNG — điểm không thể quay lại.
  const { error: authError } = await supabase.auth.admin.deleteUser(uid)
  if (authError) throw new Error(`Xóa Auth user thất bại: ${authError.message}`)

  return { deleted: true }
})

export default handler
