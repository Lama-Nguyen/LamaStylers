import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { MARKETS, CATEGORIES_ALLOWED, cleanQuery } from '../_lib/affiliateCore.js';

/**
 * affiliateClick — ghi 1 lượt bấm thẻ affiliate (uid, loại đồ, sàn) để biết sàn nào ra đơn.
 * Client gọi (không chờ) ngay trước khi mở /api/go.
 */





const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { market, category, keyword, source } = request.data || {}
  if (!(MARKETS as any)[market]) throw new HttpsError('invalid-argument', 'Sàn không hợp lệ')
  if (!CATEGORIES_ALLOWED.includes(category)) throw new HttpsError('invalid-argument', 'Loại đồ không hợp lệ')

  // Bảng affiliate_clicks (01_schema.sql) chỉ có cột target (text), chưa có
  // cột riêng market/category/keyword/source — giữ toàn bộ thông tin trong
  // target dạng JSON để không mất dữ liệu phân tích (mở rộng cột sau nếu cần).
  const { error } = await supabase.from('affiliate_clicks').insert({
    user_id: uid,
    target: JSON.stringify({
      market,
      category,
      keyword: cleanQuery(keyword),
      source: ['analysis', 'chat', 'outfit'].includes(source) ? source : 'other',
    }),
  })
  if (error) throw new HttpsError('internal', 'Không thể ghi lượt bấm lúc này.')
  return { ok: true }
})

export default handler
