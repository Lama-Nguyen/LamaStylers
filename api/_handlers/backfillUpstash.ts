import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { embedAndUpsertItem, embedTexts, upsertItem } from '../_lib/upstashVector.js';
import { logWarn } from '../_lib/logger.js';

// backfillUpstash — tạo embedding cho món đồ / outfit chưa có vector
// trong Upstash Vector (thay backfillWeaviate cũ dùng Weaviate; xem
// archive/weaviate/ và docs/adr/08-upstash-vector-rag.md).
//
// Gọi khi: (1) client vừa lưu món mới — gọi fire-and-forget sau khi lưu;
// (2) user bấm "đồng bộ lại"; (3) chạy tay sau khi tạo index Upstash.
// Input: { itemIds?: string[] } — tối đa 20 id/lần. Bỏ trống = lấy tối đa
// 20 món đồ cũ nhất của chính user (chưa biết món nào đã có vector vì
// vector nằm ở Upstash, không còn cột embedding trong Postgres — upsert
// lại là idempotent nên chạy lại an toàn). Nếu tủ đồ ít hơn 20 món thì
// lấy thêm outfit để lấp đủ 20.
// Key: ưu tiên GEMINI_API_KEY hệ thống; userApiKey (BYOK, client gửi kèm)
// chỉ dùng thoáng qua cho request này, KHÔNG lưu lại (đúng quy tắc BYOK).
// Lỗi từng món được nuốt + báo trong kết quả — 1 món lỗi không chặn cả lô.
// Không trừ quota chat/outfit; mỗi món tốn đúng 1 request embedding free.

const MAX_BATCH = 20

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { itemIds, userApiKey } = request.data || {}

  const apiKey = (typeof userApiKey === 'string' && userApiKey.trim().length > 10)
    ? userApiKey.trim()
    : process.env.GEMINI_API_KEY
  if (!apiKey) throw new HttpsError('internal', 'Dịch vụ AI chưa sẵn sàng. Vui lòng thử lại sau.')
  if (!process.env.UPSTASH_VECTOR_REST_URL || !process.env.UPSTASH_VECTOR_REST_TOKEN) {
    throw new HttpsError('internal', 'Upstash Vector chưa được cấu hình (thiếu UPSTASH_VECTOR_REST_URL / UPSTASH_VECTOR_REST_TOKEN).')
  }

  let ids = Array.isArray(itemIds) ? itemIds.filter((id: any) => typeof id === 'string') : []
  if (ids.length > MAX_BATCH) ids = ids.slice(0, MAX_BATCH)

  const jobs: { kind: 'clothing' | 'outfit'; item: any }[] = []
  if (ids.length > 0) {
    const { data: items, error } = await supabase
      .from('clothing_items')
      .select('*')
      .eq('user_id', uid)
      .is('deleted_at', null)
      .in('id', ids)
    if (error) throw new HttpsError('internal', 'Không thể tải món đồ lúc này.')
    for (const item of items || []) jobs.push({ kind: 'clothing', item })
    const { data: outfits, error: outErr } = await supabase
      .from('outfits')
      .select('*')
      .eq('user_id', uid)
      .in('id', ids)
    if (outErr) throw new HttpsError('internal', 'Không thể tải outfit lúc này.')
    for (const outfit of outfits || []) jobs.push({ kind: 'outfit', item: outfit })
  } else {
    const { data: items, error } = await supabase
      .from('clothing_items')
      .select('*')
      .eq('user_id', uid)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .limit(MAX_BATCH)
    if (error) throw new HttpsError('internal', 'Không thể tải món đồ lúc này.')
    for (const item of items || []) jobs.push({ kind: 'clothing', item })
    if (jobs.length < MAX_BATCH) {
      const { data: outfits, error: outErr } = await supabase
        .from('outfits')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: true })
        .limit(MAX_BATCH - jobs.length)
      if (outErr) throw new HttpsError('internal', 'Không thể tải outfit lúc này.')
      for (const outfit of outfits || []) jobs.push({ kind: 'outfit', item: outfit })
    }
  }

  const results: any[] = []
  for (const job of jobs) {
    try {
      if (job.kind === 'outfit') {
        // Outfit không có buildEmbeddingText riêng: gom title/occasion/season/style.
        const o: any = job.item
        const text = [o.title, o.occasion, o.season, o.style, ...(Array.isArray(o.items) ? o.items.map((i: any) => String(i?.id || i || '')) : [])]
          .filter(Boolean).join(', ')
        const [vec] = await embedTexts({ apiKey, texts: [text || o.id] })
        await upsertItem({
          id: o.id,
          userId: uid,
          kind: 'outfit',
          text: text || o.id,
          category: null,
          occasion: o.occasion || null,
          color: null,
          vector: vec,
        })
      } else {
        await embedAndUpsertItem({ apiKey, item: job.item, kind: 'clothing' })
      }
      results.push({ id: job.item.id, kind: job.kind, ok: true })
    } catch (e: any) {
      logWarn('backfillUpstash', uid, 'Embed thất bại cho 1 món (bỏ qua)', { id: job.item.id, error: e.message })
      results.push({ id: job.item.id, kind: job.kind, ok: false, error: e.message })
    }
  }
  const done = results.filter((r: any) => r.ok).length
  return { success: true, total: jobs.length, embedded: done, failed: jobs.length - done, results }
})

export default handler
