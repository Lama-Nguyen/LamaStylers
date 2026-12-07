import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { logInfo } from '../_lib/logger.js';

// submitOutfitFeedback — Supabase.
//
// Map DB cũ → Supabase:
//   outfits/{outfitId} { userId, items: [itemId...] } → bảng outfits
//   { user_id, items jsonb (mảng id) }.
//   clothing_items/{id} → bảng clothing_items, đọc bằng .in('id', itemIds).
//   outfit_feedback/{uid}_{outfitId} → bảng outfit_feedback, unique
//   (user_id, outfit_id); upsert onConflict 'user_id,outfit_id'.
//   users/{uid} { stylePreferences } → profiles.style_preferences (jsonb).
//   runTransaction → đọc rồi ghi tuần tự, có check tường minh (vote trùng
//   thì không ghi lại; đổi vote thì trừ phiếu cũ trước khi cộng phiếu mới).
//
// LƯU Ý SCHEMA: 01_schema.sql chưa có cột profiles.style_preferences —
// cần ALTER TABLE profiles ADD COLUMN style_preferences jsonb trước khi
// chạy thật (xem báo cáo migration). Logic dưới đây giữ nguyên hành vi
// học sở thích của bản cũ, không cắt bỏ.






function extractAttributes(items: any) {
  const colors: any[] = [], styles: any[] = [], fits: any[] = [], patterns: any[] = []
  items.forEach((i: any) => {
    const color = typeof i.color === 'object' ? i.color?.primary : i.color
    if (color) colors.push(color)
    if (i.fit) fits.push(i.fit)
    if (i.pattern) patterns.push(i.pattern)
    const tags = i.description?.style_tags
    if (Array.isArray(tags)) styles.push(...tags)
  })
  return { colors, styles, fits, patterns }
}

function applyDelta(bucket: any, key: any, field: any, delta: any) {
  if (!bucket[key]) bucket[key] = { liked: 0, disliked: 0 }
  bucket[key][field] = Math.max(0, (bucket[key][field] || 0) + delta)
}

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { outfitId, liked } = request.data

  if (!outfitId || typeof outfitId !== 'string')
    throw new HttpsError('invalid-argument', 'Thiếu outfitId')
  // (v3.1.29) liked=null = thu hồi vote (bấm lại nút đang chọn).
  if (liked !== null && typeof liked !== 'boolean')
    throw new HttpsError('invalid-argument', 'liked phải là true/false/null')

  const { data: outfit, error: outfitError } = await supabase
    .from('outfits')
    .select('id, user_id, items')
    .eq('id', outfitId)
    .maybeSingle()
  if (outfitError) throw outfitError
  if (!outfit) throw new HttpsError('not-found', 'Không tìm thấy outfit')
  if (outfit.user_id !== uid) throw new HttpsError('permission-denied', 'Không có quyền')

  // outfit.items là mảng id (chuỗi); phòng thủ khi phần tử là object { id }.
  const rawItems = Array.isArray(outfit.items) ? outfit.items : []
  const itemIds = rawItems
    .map((i: any) => (typeof i === 'string' ? i : i?.id))
    .filter((id: any) => typeof id === 'string' && id.length > 0)

  let items = []
  if (itemIds.length > 0) {
    const { data: itemsData, error: itemsError } = await supabase
      .from('clothing_items')
      .select('*')
      .in('id', itemIds)
    if (itemsError) throw itemsError
    items = itemsData || []
  }
  const { colors, styles, fits, patterns } = extractAttributes(items)

  // Đọc feedback cũ + stylePreferences hiện tại.
  const { data: prevFeedback, error: feedbackError } = await supabase
    .from('outfit_feedback')
    .select('liked')
    .eq('user_id', uid)
    .eq('outfit_id', outfitId)
    .maybeSingle()
  if (feedbackError) throw feedbackError

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('style_preferences')
    .eq('id', uid)
    .maybeSingle()
  if (profileError) throw profileError

  const prefs = profile?.style_preferences || {
    colors: {}, styles: {}, fits: {}, patterns: {}, totalFeedback: 0,
  }
  // Đảm bảo đủ bucket khi row cũ thiếu field.
  for (const k of ['colors', 'styles', 'fits', 'patterns']) {
    if (!prefs[k] || typeof prefs[k] !== 'object') prefs[k] = {}
  }

  const previousVote = prevFeedback ? prevFeedback.liked : null

  // Nếu vote y hệt lần trước (bấm 👍 lại khi đã 👍) → không tính thêm, tránh cộng dồn sai
  if (previousVote === liked) {
    return { success: true, totalFeedback: prefs.totalFeedback || 0 }
  }

  // Nếu đổi vote (👍 → 👎 hoặc ngược lại) → trừ phiếu cũ trước khi cộng phiếu mới
  const applyVote = (isLike: any, sign: any) => {
    const field = isLike ? 'liked' : 'disliked'
    colors.forEach((c: any) => applyDelta(prefs.colors,   c, field, sign))
    styles.forEach((s: any) => applyDelta(prefs.styles,   s, field, sign))
    fits.forEach((f: any) => applyDelta(prefs.fits,     f, field, sign))
    patterns.forEach((p: any) => applyDelta(prefs.patterns, p, field, sign))
  }

  // (v3.1.29) Thu hồi vote (liked=null): xoá feedback, trừ ngược delta
  // sở thích đã cộng lúc vote, giảm totalFeedback.
  if (liked === null) {
    if (previousVote !== null) applyVote(previousVote, -1)
    prefs.totalFeedback = Math.max(0, (prefs.totalFeedback || 0) - 1)
    const { error: prefsError } = await supabase
      .from('profiles')
      .update({ style_preferences: prefs })
      .eq('id', uid)
    if (prefsError) throw prefsError
    const { error: delError } = await supabase
      .from('outfit_feedback')
      .delete()
      .eq('user_id', uid)
      .eq('outfit_id', outfitId)
    if (delError) throw delError
    logInfo('submitOutfitFeedback', uid, 'Đã thu hồi feedback', { outfitId })
    return { success: true, totalFeedback: prefs.totalFeedback }
  }

  if (previousVote !== null) applyVote(previousVote, -1)
  applyVote(liked, +1)

  prefs.totalFeedback = (previousVote === null) ? (prefs.totalFeedback || 0) + 1 : (prefs.totalFeedback || 0)

  const { error: prefsError } = await supabase
    .from('profiles')
    .update({ style_preferences: prefs })
    .eq('id', uid)
  if (prefsError) throw prefsError

  const { error: upsertError } = await supabase
    .from('outfit_feedback')
    .upsert({ user_id: uid, outfit_id: outfitId, liked }, { onConflict: 'user_id,outfit_id' })
  if (upsertError) throw upsertError

  logInfo('submitOutfitFeedback', uid, 'Đã ghi nhận feedback', { outfitId, liked, changed: true })

  return { success: true, totalFeedback: prefs.totalFeedback }
})

export default handler
