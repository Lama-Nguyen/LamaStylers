import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { checkAndConsumeRateLimit, refundRateLimit } from '../_lib/rateLimits.js';
import { editOutfitWithAI } from '../_lib/outfit/aiOrchestrator.js';
import { sanitizeText } from '../_lib/inputSanitizer.js';
import { logInfo, logWarn, logError } from '../_lib/logger.js';
import { withTimeoutGuard } from '../_lib/withTimeout.js';
import { buildPreferenceSummary } from '../_lib/outfit/preferenceSummary.js';
import { randomUUID } from 'node:crypto';

async function readUserContext(uid: any) {
  try {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).single()
    if (error || !data) return { isPremium: false, stylePreferences: null }
    const expiry  = data.premium_expiry ? new Date(data.premium_expiry) : null
    const expired = expiry instanceof Date && !isNaN(expiry.getTime()) && expiry < new Date()
    return {
      isPremium: data.is_premium === true && !expired,
      // 01_schema.sql chưa có cột style_preferences trên profiles nên
      // luôn là null cho tới khi schema bổ sung cột này.
      stylePreferences: data.style_preferences || null,
    }
  } catch (e: any) {
    logWarn('editOutfit', uid, 'Không đọc được profiles row, fallback Free', { error: e.message })
    return { isPremium: false, stylePreferences: null }
  }
}

// Khóa chống chạy song song qua bảng generation_locks (id text PK).
// Acquire = insert; trùng PK + chưa hết hạn = đang bị khóa; hết hạn thì
// takeover bằng update có điều kiện expires_at <= now (chỉ 1 bên thắng).
async function acquireGenerationLock(lockId: any, uid: any, ttlMs: any) {
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()
  const { error } = await supabase.from('generation_locks')
    .insert({ id: lockId, user_id: uid, expires_at: expiresAt })
  if (!error) return true
  if (error.code !== '23505') throw error
  const { data: updated, error: updErr } = await supabase.from('generation_locks')
    .update({ user_id: uid, expires_at: expiresAt })
    .eq('id', lockId).lte('expires_at', new Date().toISOString()).select('id')
  if (updErr) throw updErr
  return Array.isArray(updated) && updated.length > 0
}

async function releaseGenerationLock(lockId: any) {
  await supabase.from('generation_locks').delete().eq('id', lockId)
}

// outfits.occasion / outfits.season là text, còn AI trả về mảng — ép về chuỗi.
function toText(value: any) {
  if (typeof value === 'string') return value || null
  if (Array.isArray(value)) return value.filter(Boolean).join(', ') || null
  return null
}

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { outfitId, lockedItemIds, styleShift, userApiKey } = request.data

  if (!outfitId || typeof outfitId !== 'string')
    throw new HttpsError('invalid-argument', 'Thiếu outfitId')
  if (!Array.isArray(lockedItemIds))
    throw new HttpsError('invalid-argument', 'lockedItemIds phải là mảng (có thể rỗng)')

  const cleanStyleShift = styleShift ? sanitizeText(styleShift, 200) : null

  const { isPremium, stylePreferences } = await readUserContext(uid)
  
  const preferenceSummary = buildPreferenceSummary(stylePreferences)

  // ── Lấy outfit + xác nhận đúng chủ sở hữu ──
  const { data: currentOutfit, error: outfitErr } = await supabase.from('outfits').select('*').eq('id', outfitId).single()
  if (outfitErr || !currentOutfit)
    throw new HttpsError('not-found', 'Không tìm thấy outfit')
  if (currentOutfit.user_id !== uid)
    throw new HttpsError('permission-denied', 'Không có quyền sửa outfit này')

  const outfitItemIds = Array.isArray(currentOutfit.items) ? currentOutfit.items : []

  // Chỉ chấp nhận khoá món thực sự nằm trong outfit hiện tại — chặn client
  // gửi id lạ không liên quan.
  const validLockedIds = lockedItemIds.filter((id: any) => outfitItemIds.includes(id))

  if (validLockedIds.length === outfitItemIds.length && !cleanStyleShift)
    throw new HttpsError('invalid-argument', 'Toàn bộ món đã bị khoá và không có yêu cầu điều chỉnh — không còn gì để sửa')

  // ── Lấy toàn bộ tủ đồ làm nguồn ứng viên thay thế ──
  const { data: itemsRows, error: itemsErr } = await supabase.from('clothing_items')
    .select('*')
    .eq('user_id', uid)
    .is('deleted_at', null)
  if (itemsErr) throw itemsErr
  const allItems = (itemsRows || []).map((row: any) => ({ ...row }))

  const candidateItemIds = allItems
    .map((i: any) => i.id)
    .filter((id: any) => !validLockedIds.includes(id))

  if (candidateItemIds.length === 0)
    throw new HttpsError('failed-precondition', 'Không còn món nào khác trong tủ đồ để thay thế')

  // ── Lock (chặn 2 request sửa cùng outfit song song) ──
  // TTL 15s: cùng lý do như generation_locks trong generateOutfits.js — đủ
  // margin cho worst-case thực tế (AI budget 50s + query/write ngoài budget
  // đó) mà không khóa oan quá lâu nếu Vercel hard-kill giữa chừng.
  const lockId = `${uid}_editOutfit`
  const acquired = await acquireGenerationLock(lockId, uid, 15_000)
  if (!acquired)
    throw new HttpsError('already-exists', 'Đang có yêu cầu chỉnh sửa khác. Vui lòng chờ.')

  let rateConsumed = false

  try {
    const rateCheck = await checkAndConsumeRateLimit(uid, 'EDIT_OUTFIT', isPremium)
    if (!rateCheck.allowed) {
      throw new HttpsError('resource-exhausted',
        `Đã hết lượt chỉnh sửa outfit hôm nay (${rateCheck.limit}/ngày). Lượt mới lúc nửa đêm (giờ VN).`)
    }
    rateConsumed = true

    const editedOutfit = await withTimeoutGuard(
      () => editOutfitWithAI(allItems, {
        currentOutfit,
        lockedItemIds: validLockedIds,
        candidateItemIds,
        styleShift: cleanStyleShift,
        userApiKey: userApiKey || null,
        isPremium: !!isPremium,
        preferenceSummary,
      }),
      50_000,
      'AI đang xử lý quá lâu. Vui lòng thử lại sau.'
    )

    // (v3.1.33) AI trả lại đúng bộ món cũ (chỉ đổi tên) thì đừng tạo
    // phiên bản mới — user sẽ thấy 2 outfit trùng nhau. Báo để user mở
    // khoá thêm món hoặc đổi yêu cầu. Lượt đã trừ sẽ được hoàn ở finally.
    const sameSet = (a: any, b: any) => {
      const sa = [...(Array.isArray(a) ? a : [])].sort().join('|')
      const sb = [...(Array.isArray(b) ? b : [])].sort().join('|')
      return sa.length > 0 && sa === sb
    }
    if (sameSet(editedOutfit?.items, outfitItemIds)) {
      throw new HttpsError('failed-precondition', 'AI giữ nguyên các món đồ — thử mở khoá thêm món hoặc thêm yêu cầu điều chỉnh (vd. "thêm phụ kiện").')
    }

    const itemImages = (editedOutfit.items || [])
      .map((id: any) => allItems.find((i: any) => i.id === id)?.image_url)
      .filter(Boolean)

    // Lưu thành bản ghi MỚI, giữ liên kết về outfit gốc — không ghi đè outfit cũ,
    // để user có thể xem lại/so sánh các phiên bản trước đó.
    
    const rootOutfitId = currentOutfit.root_outfit_id || outfitId
    if (!currentOutfit.root_outfit_id) {
      // Lần đầu outfit này được sửa — outfit gốc chưa có field rootOutfitId,
      // tự vá để query lấy toàn bộ version sau này tìm được cả bản gốc.
      try {
        await supabase.from('outfits').update({ root_outfit_id: rootOutfitId }).eq('id', outfitId)
      } catch (_: any) { /* ignore — giống .catch(() => {}) bản cũ */ }
    }
    const { count: versionsCount, error: versionsErr } = await supabase.from('outfits')
      .select('id', { count: 'exact', head: true })
      .eq('root_outfit_id', rootOutfitId)
    if (versionsErr) throw versionsErr
    const versionNumber = (versionsCount || 0) + 1 // versionsCount giờ đã gồm cả bản gốc (vừa tự vá ở trên)

    const newOutfitId = randomUUID()
    const { error: insertErr } = await supabase.from('outfits').insert({
      id: newOutfitId,
      user_id: uid,
      items: editedOutfit.items || [],
      item_images: itemImages,
      title: editedOutfit.routeName || editedOutfit.title || null,
      occasion: toText(editedOutfit.occasion),
      season: toText(editedOutfit.season ?? editedOutfit.recommended_season),
      style: toText(editedOutfit.style),
      root_outfit_id: rootOutfitId,
      parent_outfit_id: outfitId,
      version_number: versionNumber,
      is_favorite: false,
    })
    if (insertErr) throw insertErr

    rateConsumed = false

    logInfo('editOutfit', uid, 'Chỉnh sửa thành công', {
      outfitId, newOutfitId, lockedCount: validLockedIds.length, versionNumber,
    })

    return { outfit: { ...editedOutfit, itemImages, routeName: editedOutfit.routeName || editedOutfit.title || 'Outfit' }, outfitId: newOutfitId, versionNumber, rootOutfitId }

  } catch (e: any) {
    if (e instanceof HttpsError) throw e

    if (e.code === 'quota_exceeded' || e.message === 'quota_exceeded') {
      throw new HttpsError('resource-exhausted',
        'Hệ thống AI đang quá tải. Bạn có thể dùng Gemini API Key cá nhân trong phần Cài đặt để tiếp tục.')
    }
    if (e.code === 'all_providers_failed' || e.message === 'all_providers_failed') {
      throw new HttpsError('unavailable',
        'Tất cả nhà cung cấp AI đều không phản hồi. Thử lại sau ít phút hoặc dùng API Key cá nhân.')
    }
    if (e.code === 'content_unsafe') {
      throw new HttpsError('invalid-argument', 'Yêu cầu điều chỉnh chứa nội dung không phù hợp')
    }
    if (e.code === 'deadline-exceeded') {
      throw new HttpsError('deadline-exceeded', e.message)
    }

    logError('editOutfit', uid, 'Chỉnh sửa thất bại', { error: e.message, code: e.code })
    throw new HttpsError('internal', 'Không thể chỉnh sửa outfit. Vui lòng thử lại.')
  } finally {
    await releaseGenerationLock(lockId).catch(() => {})
    if (rateConsumed) {
      refundRateLimit(uid, 'EDIT_OUTFIT').catch((err: any) =>
        logWarn('editOutfit', uid, 'refundRateLimit thất bại (không chặn)', { error: err.message })
      )
    }
  }
})

export default handler
