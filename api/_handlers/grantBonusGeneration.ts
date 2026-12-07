import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { logInfo, logWarn } from '../_lib/logger.js';
import { getVietnamDateKey } from '../_lib/rateLimits.js';
import { RATE_LIMITS } from '../_lib/constants.js';

/**
 * grantBonusGeneration — Cộng lượt generate sau khi xem quảng cáo
 *
 * Giới hạn chống spam: tối đa MAX_BONUS_PER_DAY lần/ngày/user (đếm chung
 * cho mọi action, không tách riêng theo action — 1 người chỉ được thưởng
 * tối đa 3 lần/ngày dù có xem QC cho nhiều tính năng khác nhau).
 * Server kiểm tra và ghi vào Supabase — client KHÔNG tự cộng localStorage.
 *
 * Map field:
 *   bonus_grants/{uid}_{date} (doc, field count) → bảng bonus_grants:
 *   1 row / 1 lần thưởng { user_id, type: action, amount: BONUS_AMOUNT,
 *   created_at }. Số lượt hôm nay = đếm row có created_at từ 00:00 giờ VN.
 *   rate_limits/{uid}_{action}_{date} (field used) → bảng rate_limits:
 *   id giữ nguyên format, used → count, expiresAt → expires_at.
 *   runTransaction → đọc rồi upsert/insert tuần tự.
 */







const BONUS_AMOUNT      = 2
const MAX_BONUS_PER_DAY = 3

// Chỉ cho phép thưởng cho action nào có trong RATE_LIMITS (constants.js) —
// tránh client gửi 1 action tuỳ ý rồi vô tình tạo/giảm nhầm 1 row rate_limits
// không hề được checkAndConsumeRateLimit() nào đọc tới.
const ALLOWED_BONUS_ACTIONS = Object.keys(RATE_LIMITS)

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const action  = (typeof request.data?.action === 'string' && request.data.action.trim())
    ? request.data.action.trim().toUpperCase()
    : 'GENERATE_OUTFITS'  // mặc định giữ hành vi cũ nếu client không gửi action

  if (!ALLOWED_BONUS_ACTIONS.includes(action)) {
    throw new HttpsError('invalid-argument', `Action "${action}" không hỗ trợ thưởng quảng cáo`)
  }

  // Dùng cùng dateKey với rateLimits.js (Vietnam timezone)
  const today = getVietnamDateKey()
  // 00:00 giờ VN hôm nay, dạng ISO (VN = UTC+7).
  const vnMidnightIso = new Date(`${today}T00:00:00+07:00`).toISOString()

  // Đếm số lần thưởng hôm nay (1 row bonus_grants = 1 lần).
  const { count: bonusCount, error: countError } = await supabase
    .from('bonus_grants')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', uid)
    .gte('created_at', vnMidnightIso)
  if (countError) throw countError
  const count = bonusCount || 0

  if (count >= MAX_BONUS_PER_DAY) {
    logWarn('grantBonusGeneration', uid, 'Đã hết lượt thưởng hôm nay', { count })
    throw new HttpsError('resource-exhausted',
      `Bạn đã nhận tối đa ${MAX_BONUS_PER_DAY} lượt thưởng hôm nay. Quay lại vào ngày mai nhé!`
    )
  }

  // Dùng đúng field `count` như rateLimits.js checkAndConsumeRateLimit
  // (DB cũ cũ: `used`).
  const rateLimitId = `${uid}_${action}_${today}`
  const { data: rateRow, error: rateError } = await supabase
    .from('rate_limits')
    .select('count')
    .eq('id', rateLimitId)
    .maybeSingle()
  if (rateError) throw rateError

  const currentUsed = rateRow?.count || 0
  const newUsed = Math.max(0, currentUsed - BONUS_AMOUNT)

  const { error: rateUpsertError } = await supabase
    .from('rate_limits')
    .upsert({
      id: rateLimitId,
      user_id: uid,
      count: newUsed,
      expires_at: new Date(Date.now() + 28 * 3600 * 1000).toISOString(),
    }, { onConflict: 'id' })
  if (rateUpsertError) throw rateUpsertError

  const { error: bonusError } = await supabase
    .from('bonus_grants')
    .insert({ user_id: uid, type: action, amount: BONUS_AMOUNT })
  if (bonusError) throw bonusError

  const result = { granted: true, action, bonusAmount: BONUS_AMOUNT, bonusRoundsToday: count + 1, limit: MAX_BONUS_PER_DAY }

  logInfo('grantBonusGeneration', uid, 'Bonus granted', result)
  return result
})

export default handler
