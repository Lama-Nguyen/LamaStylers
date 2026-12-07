import { withAuth, supabase } from '../_lib/withAuth.js';
import { computeGaps, buildCards, availableMarkets } from '../_lib/affiliateCore.js';

/**
 * getAffiliateSuggestions — thẻ gợi ý mua món còn thiếu, tính từ tủ đồ thật.
 * Không gọi AI, không tốn lượt chat/outfit. Trả [] nếu chưa cấu hình env affiliate.
 */





// computeGaps (lib/affiliateCore, không đổi) đọc field camelCase
// (deletedAt, custom_type, occasion_tags...) nên map thêm alias camelCase
// cho các field Supabase snake_case, giữ nguyên các field gốc.
function toAffiliateItem(row: any) {
  return {
    ...row,
    userId: row.user_id,
    imageUrl: row.image_url,
    imagePublicId: row.image_public_id,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
  }
}

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  if (availableMarkets().length === 0) return { cards: [], enabled: false }

  const [{ data: rows }, { data: profile }] = await Promise.all([
    supabase
      .from('clothing_items')
      .select('*')
      .eq('user_id', uid)
      .limit(200),
    supabase
      .from('profiles')
      .select('gender')
      .eq('id', uid)
      .single(),
  ])
  const items = (rows || []).map(toAffiliateItem)
  const gender = profile ? profile.gender : null
  const cards = buildCards(computeGaps(items, { gender }))
  return { cards, enabled: true, itemCount: items.filter((i: any) => !i.deletedAt).length }
})

export default handler
