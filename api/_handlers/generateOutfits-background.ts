import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { generateOutfitsWithAI } from '../_lib/outfit/aiOrchestrator.js';
import { selectItems } from '../_lib/outfit/itemSelector.js';
import { deduplicateOutfits, enforceBatchDiversity, summarizeRecentOutfits, enforceOutfitComposition, topUpOutfitsWithWardrobeCombos } from '../_lib/outfit/outfitDeduplicator.js';
import { sanitizeText } from '../_lib/inputSanitizer.js';
import { logInfo, logError } from '../_lib/logger.js';
import { getLimit, getVietnamDateKey } from '../_lib/rateLimits.js';
import { claimDecision, stableOutfitId, RESUME_STALE_MS } from '../_lib/outfit/jobCore.js';
import { randomUUID } from 'node:crypto';
import { buildPreferenceSummary } from '../_lib/outfit/preferenceSummary.js';
import { buildBodyMeasurementsSummary } from '../_lib/outfit/bodyMeasurementsSummary.js';

// Vercel background function: HTTP 202 is returned immediately; processing and
// progress/result persistence continue independently of the browser connection.










const JOBS = 'outfit_generation_jobs'

// outfits.occasion / outfits.season là text, còn AI trả về mảng — ép về chuỗi.
function toText(value: any) {
  if (typeof value === 'string') return value || null
  if (Array.isArray(value)) return value.filter(Boolean).join(', ') || null
  return null
}

async function markJob(jobId: any, status: any, message: any, progress: any, extras: any = {}) {
  await supabase.from(JOBS)
    .update({ status, message, progress, phase: status, ...extras })
    .eq('id', jobId)
}

const handler = withAuth(async ({ auth, data }: any) => {
  const { uid } = auth
  const { jobId, userId, userText, userApiKey } = data || {}
  if (!jobId || typeof jobId !== 'string' || !/^[A-Za-z0-9_-]{10,80}$/.test(jobId))
    throw new HttpsError('invalid-argument', 'Mã job không hợp lệ')
  if (userId !== uid) throw new HttpsError('permission-denied', 'Không có quyền')

  const lockId = `${uid}_generateOutfits`
  const releaseLock = async () => {
    try {
      await supabase.from('generation_locks').delete().eq('id', lockId).eq('job_id', jobId)
    } catch (_: any) { /* ignore — khóa tự hết hạn theo expires_at */ }
  }

  // Claim job: chỉ job đang 'queued' của đúng user mới chuyển sang 'processing'.
  // Job khác / đã claim rồi → coi như duplicate, trả accepted để client không retry.
  const { data: jobRow, error: jobErr } = await supabase.from(JOBS).select('*').eq('id', jobId).single()
  if (jobErr || !jobRow) throw new HttpsError('not-found', 'Không tìm thấy yêu cầu tạo outfit')
  const claim = claimDecision(jobRow, uid)
  if (claim === 'missing') throw new HttpsError('not-found', 'Không tìm thấy yêu cầu tạo outfit')
  // (v3.1.34) Job quá cũ mà vẫn 'processing' (đã thử resume nhiều lần):
  // đánh failed luôn để user thử lại, thay vì chờ stale detection 5 phút.
  if (claim === 'expired') {
    await markJob(jobId, 'failed', 'AI đang quá tải, vui lòng thử lại sau ít phút. Lượt chưa bị trừ.', 100, { error_code: 'deadline-exceeded' }).catch(() => {})
    await releaseLock()
    logError('generateOutfits-background', uid, 'Generation expired after retries', { jobId })
    return { accepted: true, failed: true }
  }
  if (claim !== 'claimed' && claim !== 'resume') return { accepted: true, duplicate: true }
  // Update có điều kiện: 'claimed' thì chỉ 1 worker thắng khi 2 invocation
  // đua nhau claim cùng job (status='queued'); 'resume' thì chỉ nhận lại
  // khi updated_at đã cũ hơn ngưỡng (worker trước chết chắc) — chống 2
  // worker resume cùng lúc.
  const claimQuery = supabase.from(JOBS)
    .update({ status: 'processing', phase: 'loading', progress: 8 })
    .eq('id', jobId)
  if (claim === 'claimed') claimQuery.eq('status', 'queued')
  else claimQuery.eq('status', 'processing').lt('updated_at', new Date(Date.now() - RESUME_STALE_MS).toISOString())
  const { data: claimedRows, error: claimErr } = await claimQuery.select('id')
  if (claimErr) throw claimErr
  if (!Array.isArray(claimedRows) || claimedRows.length === 0) return { accepted: true, duplicate: true }
  if (claim === 'resume') logInfo('generateOutfits-background', uid, 'Resuming stalled job', { jobId })

  try {
    const [{ data: userRow }, { data: itemsRows, error: itemsErr }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', uid).single(),
      supabase.from('clothing_items').select('*').eq('user_id', uid).is('deleted_at', null),
    ])
    if (itemsErr) throw itemsErr
    const itemsSnap = itemsRows || []
    if (itemsSnap.length < 2) throw new HttpsError('failed-precondition', 'Cần ít nhất 2 món quần áo để tạo outfit')
    const user = userRow || {}
    const expiry = user.premium_expiry ? new Date(user.premium_expiry) : null
    const isPremium = user.is_premium === true && !(expiry instanceof Date && !isNaN(expiry.getTime()) && expiry < new Date())
    const bodyMeasurements = user.body_measurements || null
    
    
    // 01_schema.sql chưa có cột style_preferences trên profiles nên
    // preferenceSummary luôn là null cho tới khi schema bổ sung cột này.
    const preferenceSummary = buildPreferenceSummary(user.style_preferences || null)
    const bodyInfo = buildBodyMeasurementsSummary(bodyMeasurements)
    const cleanText = sanitizeText(typeof userText === 'string' ? userText : '', 500)
    const allItems = itemsSnap.map((row: any) => ({ ...row }))

    await markJob(jobId, 'processing', 'Đang chọn các món trong tủ đồ...', 18)
    const { data: recentRows, error: recentErr } = await supabase.from('outfits')
      .select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(20)
    if (recentErr) throw recentErr
    const recentOutfits = (recentRows || []).map((row: any) => ({ ...row, routeName: row.title || 'Outfit' }))
    const { selected: items, contextFallback } = selectItems(allItems, cleanText, recentOutfits)
    const recentOutfitSummaries = summarizeRecentOutfits(recentOutfits, 10)
    const likedOutfits = recentOutfits.filter((o: any) => o.is_favorite === true).slice(0, 3)

    await markJob(jobId, 'processing', 'AI đang phân tích và phối đồ...', 35)
    const rawOutfits = await generateOutfitsWithAI(items, cleanText, {
      userApiKey: typeof userApiKey === 'string' && userApiKey.length > 10 ? userApiKey : null,
      isPremium, recentOutfitSummaries, likedOutfits, preferenceSummary, bodyInfo,
    })
    if (!rawOutfits?.length) throw new Error('AI không tạo được outfit nào.')

    const deduped = deduplicateOutfits(rawOutfits, recentOutfits)
    // Đa dạng theo lô: không trùng lõi, không lạm dụng 1 món quá 2 outfit/lô.
    const itemsById = new Map(allItems.map((i: any) => [i.id, i]))
    const diverse = enforceBatchDiversity(deduped, recentOutfits, itemsById)
    const batchOutfits = diverse.length ? diverse : (deduped.length ? deduped : rawOutfits)
    // (v3.1.33) Ép cấu trúc 4–5 món (1 quần + 1–2 áo + 1 giày; mũ/phụ
    // kiện tối đa 1 mũ + 2 phụ kiện và chỉ khi user yêu cầu trong
    // userText). Outfit dưới 3 món bị loại.
    const includeExtras = /phụ kiện|phu kien|mũ|\bmu\b/i.test(cleanText || '')
    const composed = enforceOutfitComposition(batchOutfits, itemsById, includeExtras)
    // (v3.1.37) Không còn fallback về batch thô: outfit dưới 3 món mà
    // lọt vào sẽ phá yêu cầu 4–5 món (kiểm chứng live 02/12: outfit
    // 2 món Hoodie + cargo lọt qua fallback này). Thiếu thì lỗi rõ
    // ràng thay vì lưu outfit lỗi.
    if (!composed.length) throw new Error('AI phối chưa đủ 4 món — thử lại sau.')
    // (v3.1.38) AI trả 3 outfit nhưng 2 bộ món trùng nhau → dedupe chỉ
    // giữ 1 (đúng), nhưng lô thiếu so với thiết kế "đúng 3 outfit".
    // Lấp đủ 3 bằng tổ hợp mới từ tủ đồ, giữ tên AI đã đặt cho các
    // outfit bị loại vì trùng bộ món.
    const dropped = rawOutfits.filter((o: any) => !batchOutfits.includes(o))
    const finalOutfits = topUpOutfitsWithWardrobeCombos(composed, dropped, itemsById, recentOutfits, includeExtras, 3)
    logInfo('generateOutfits-background', uid, 'Outfit pipeline counts', {
      raw: rawOutfits.length, deduped: deduped.length, diverse: diverse.length, composed: composed.length, final: finalOutfits.length,
    })
    const dateKey = getVietnamDateKey()
    const limit = getLimit('GENERATE_OUTFITS', isPremium)
    const rateId = limit === null ? null : `${uid}_GENERATE_OUTFITS_${dateKey}`

    await markJob(jobId, 'processing', 'Đang lưu kết quả an toàn...', 82)
    // Thay transaction DB cũ bằng các gọi Supabase tuần tự + check tường minh.
    // Idempotency: outfit dùng id uuid mới, còn stableOutfitId(jobId, i) lưu ở
    // cột outfits.legacy_id (unique) — chạy lại sau khi đã lưu thì tái sử
    // dụng outfit cũ thay vì insert trùng.
    const commitResult = await (async () => {
      const { data: jobNow, error: jobNowErr } = await supabase.from(JOBS).select('*').eq('id', jobId).single()
      if (jobNowErr || !jobNow) throw new Error('Job ownership changed')
      if (jobNow.user_id !== uid) throw new Error('Job ownership changed')
      if (jobNow.status === 'completed') return { alreadyCompleted: true, used: null }
      if (jobNow.status !== 'processing') throw new Error('Job is not processing')

      let used = 0
      if (rateId) {
        const { data: rateRow } = await supabase.from('rate_limits').select('count').eq('id', rateId).single()
        used = rateRow?.count || 0
        if (limit !== null && used >= limit) return { quotaExceeded: true }
      }

      const stableIds = finalOutfits.map((_: any, i: any) => stableOutfitId(jobId, i))
      const { data: existingRows } = await supabase.from('outfits')
        .select('id, legacy_id').in('legacy_id', stableIds)
      const byStableId = new Map((existingRows || []).map((r: any) => [r.legacy_id, r.id]))
      // (v3.1.33) Outfit AI cũ không được yêu thích sẽ biến mất khi tạo
      // đợt mới — chỉ giữ lại outfit đã thả ❤️ và các phiên bản cùng gốc
      // với outfit đã yêu thích (để không xóa nhầm phiên bản đang xem
      // của một outfit đã lưu). Chạy trước khi insert đợt mới.
      // (v3.1.36) Tên outfit AI đặt có thể trùng tên outfit đã có (vd.
      // lô mới cũng tên "Smart Casual Hiện Đại") — ghi lại để đánh số
      // tên mới cho khỏi trùng trong danh sách.
      let existingTitles = new Set()
      try {
        const { data: userOutfits } = await supabase.from('outfits')
          .select('id, is_favorite, root_outfit_id, title').eq('user_id', uid)
        const protectedRoots = new Set(
          (userOutfits || [])
            .filter((o: any) => o.is_favorite === true)
            .map((o: any) => o.root_outfit_id || o.id)
        )
        existingTitles = new Set(
          (userOutfits || [])
            .map((o: any) => (o.title || '').trim().toLowerCase())
            .filter(Boolean),
        )
        const pruneIds = (userOutfits || [])
          .filter((o: any) => o.is_favorite !== true && !protectedRoots.has(o.root_outfit_id || o.id))
          .map((o: any) => o.id)
        if (pruneIds.length) {
          await supabase.from('outfits').delete().in('id', pruneIds).eq('user_id', uid)
        }
      } catch (_: any) { /* prune thất bại: đợt mới vẫn lưu, chỉ không dọn cũ */ }
      const outfitIds = []
      const rowsToInsert = []
      for (let i = 0; i < finalOutfits.length; i++) {
        const outfit = finalOutfits[i]
        // item_images: thumbnail cho frontend (outfit.itemImages).
        // Cột đã có trong 01_schema.sql (patch 2026-11-29).
        const itemImages = (outfit.items || []).map((id: any) => allItems.find((item: any) => item.id === id)?.image_url).filter(Boolean)
        if (byStableId.has(stableIds[i])) {
          outfitIds.push(byStableId.get(stableIds[i]))
          // Backfill thumbnail cho outfit cũ tạo trước khi có cột item_images.
          await supabase.from('outfits').update({ item_images: itemImages }).eq('id', byStableId.get(stableIds[i]))
          continue
        }
        // (v3.1.36) Tên trùng outfit đã có → đánh số "Tên 2", "Tên 3"...
        let title = outfit.routeName || outfit.title || null
        if (title) {
          const base = String(title).trim()
          let candidate = base
          let n = 2
          while (existingTitles.has(candidate.toLowerCase())) {
            candidate = `${base} ${n}`
            n += 1
          }
          existingTitles.add(candidate.toLowerCase())
          title = candidate
        }
        const newId = randomUUID()
        outfitIds.push(newId)
        rowsToInsert.push({
          id: newId,
          user_id: uid,
          items: outfit.items || [],
          item_images: itemImages,
          generation_job_id: jobId,
          title,
          occasion: toText(outfit.occasion),
          season: toText(outfit.season ?? outfit.recommended_season),
          style: toText(outfit.style),
          is_favorite: false,
          legacy_id: stableIds[i],
        })
      }
      if (rowsToInsert.length) {
        const { error: insErr } = await supabase.from('outfits').insert(rowsToInsert)
        if (insErr) throw insErr
      }
      if (rateId) {
        const { error: rateErr } = await supabase.from('rate_limits').upsert(
          { id: rateId, user_id: uid, count: used + 1, expires_at: new Date(Date.now() + 28 * 3600_000).toISOString() },
          { onConflict: 'id' }
        )
        if (rateErr) throw rateErr
      }
      // outfit_generation_jobs đã có cột quota_used / started_at /
      // completed_at (patch schema 2026-11-29) — ghi completed_at.
      const { error: jobUpdErr } = await supabase.from(JOBS).update({
        status: 'completed', phase: 'completed', progress: 100, message: 'Đã tạo xong outfit!',
        outfit_ids: outfitIds, count: outfitIds.length,
        completed_at: new Date().toISOString(),
        context_fallback: contextFallback,
      }).eq('id', jobId)
      if (jobUpdErr) throw jobUpdErr
      return { outfitIds, used: rateId ? used + 1 : null }
    })()

    if (commitResult.quotaExceeded) throw new HttpsError('resource-exhausted', 'Đã hết lượt tạo outfit hôm nay. Vui lòng thử lại vào ngày mai.')
    await releaseLock()
    logInfo('generateOutfits-background', uid, 'Generation completed', { selected: items.length, count: finalOutfits.length, isPremium })
    return { accepted: true, ...commitResult }
  } catch (error: any) {
    const safeMessage = error instanceof HttpsError
      ? error.message
      : /quota_exceeded|all_providers_failed/.test(error.code || error.message || '')
        ? 'Nhà cung cấp AI đang bận. Vui lòng thử lại sau hoặc kiểm tra API Key cá nhân.'
        : 'Không thể tạo outfit. Vui lòng thử lại sau.'
    await markJob(jobId, 'failed', safeMessage, 100, { error_code: error.code || 'internal' }).catch(() => {})
    await releaseLock()
    logError('generateOutfits-background', uid, 'Generation failed', { error: error.message, code: error.code })
    return { accepted: true, failed: true }
  }
})

export default handler
