import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { logWarn } from '../_lib/logger.js';

// redeemGiftCode — Supabase.
//
// Map DB cũ → Supabase:
//   gift_code_attempts/{uid} { attempts, windowStart, lastAttempt } → bảng
//   gift_code_attempts { id = uid, count, last_attempt, expires_at }.
//   Cửa sổ 10 phút: expires_at = thời điểm hết cửa sổ; hết cửa sổ thì reset.
//   users/{uid} { isPremium, premiumExpiry, credits, usedGiftCodes } → bảng
//   profiles { is_premium, premium_expiry, credits }; usedGiftCodes thay bằng
//   bảng gift_code_usage (unique(user_id, code)) — insert chống double-redeem
//   bằng unique constraint, không còn đọc array rồi mới ghi.
//   gift_code_usage/{code} { count } (đếm tổng lượt dùng cho maxUses) → đếm
//   row trong gift_code_usage where code = ... (mỗi lượt dùng là 1 row).
//   FieldValue.increment(n) → supabase.rpc('add_credits', ...).
//   FieldValue.delete() (lifetime: xoá premiumExpiry) → set premium_expiry = null.
//   Timestamp.fromDate / toDate → ISO string / new Date(...).
//   runTransaction → insert usage (atomic guard) rồi đọc profile, cộng credit
//   bằng RPC, update profile — tuần tự, có check tường minh.





const RATE_WINDOW_SECONDS = 10 * 60
const MAX_ATTEMPTS        = 5

async function checkRateLimit(uid: any) {
  const nowMs = Date.now()
  const { data, error } = await supabase
    .from('gift_code_attempts')
    .select('count, expires_at')
    .eq('id', uid)
    .maybeSingle()
  if (error) throw error

  const expiresMs = data?.expires_at ? new Date(data.expires_at).getTime() : 0
  const windowExpired = !data || !expiresMs || nowMs >= expiresMs
  const attempts = windowExpired ? 0 : (data.count ?? 0)

  if (attempts >= MAX_ATTEMPTS) {
    const retryAfterSecs = Math.max(0, Math.ceil((expiresMs - nowMs) / 1000))
    return { allowed: false, retryAfterSecs }
  }

  const newExpiresAt = windowExpired
    ? new Date(nowMs + RATE_WINDOW_SECONDS * 1000).toISOString()
    : data.expires_at
  const { error: upsertError } = await supabase
    .from('gift_code_attempts')
    .upsert({
      id: uid,
      count: attempts + 1,
      last_attempt: new Date(nowMs).toISOString(),
      expires_at: newExpiresAt,
    }, { onConflict: 'id' })
  if (upsertError) throw upsertError
  return { allowed: true }
}

async function resetAttempts(uid: any) {
  // Xoá lặng lẽ như bản cũ (.delete().catch(() => {})).
  try {
    await supabase.from('gift_code_attempts').delete().eq('id', uid)
  } catch (_: any) { /* bỏ qua */ }
}

function loadGiftCodes() {
  if (process.env.GIFT_CODES_JSON) {
    try {
      return JSON.parse(process.env.GIFT_CODES_JSON)
    } catch (e: any) {
      console.error('[redeemGiftCode] GIFT_CODES_JSON parse error:', e.message)
    }
  }

  // Dev codes chỉ khi bật tường minh GIFT_CODES_ALLOW_DEV=1
  // KHÔNG tự load theo NODE_ENV để tránh lộ lên prod nếu quên set env
  if (process.env.GIFT_CODES_ALLOW_DEV === '1') {
    return {
      // DEV_3DAYS: theo yêu cầu Tyler 01/12/2026 — Premium 3 ngày + 50 credit.
      // Mỗi tài khoản chỉ nhập được 1 lần: unique(user_id, code) trong bảng
      // gift_code_usage chặn nhập lần 2 ở tầng DB (xem 01_schema.sql).
      // (DEV_3DAY cũ 100 credit đã bỏ — trùng tên gây nhầm.)
      'DEV_3DAYS':   { label: 'Dev — 3 ngày Premium + 50 credit', type: 'timed',    days: 3,  credits: 50 },
      // DEV_FOREVER: vĩnh viễn (premium_expiry = null) + credit coi như vô hạn.
      // DB không có cột "unlimited" nên dùng số lớn 999999 thay cho vô hạn.
      'DEV_FOREVER': { label: 'Dev — Lifetime + credit vô hạn',    type: 'lifetime',           credits: 999999 },
    }
  }

  return {}
}

const handler = withAuth(async (request: any) => {
  const { uid }  = request.auth
  const { code } = request.data

  if (!code || typeof code !== 'string' || code.trim().length === 0)
    throw new HttpsError('invalid-argument', 'Vui lòng nhập gift code.')

  const { allowed, retryAfterSecs } = await checkRateLimit(uid)
  if (!allowed) {
    const mins = Math.ceil((retryAfterSecs || 0) / 60)
    throw new HttpsError(
      'resource-exhausted',
      `Đã thử quá nhiều lần. Vui lòng đợi ${mins} phút trước khi thử lại.`
    )
  }

  const trimmed = code.trim()
  const CODES   = loadGiftCodes()
  const config  = CODES[trimmed]

  if (!config)
    throw new HttpsError('not-found', 'Gift code không tồn tại hoặc đã hết hiệu lực.')

  // Thứ tự check giữ như bản DB cũ: đã dùng (user này) trước, hết lượt
  // chung (maxUses) sau. Select này chỉ để giữ thứ tự lỗi; chốt chặn chống
  // double-redeem thật sự vẫn là insert unique ở dưới.
  const { data: existingUsage, error: existingError } = await supabase
    .from('gift_code_usage')
    .select('id')
    .eq('user_id', uid)
    .eq('code', trimmed)
    .maybeSingle()
  if (existingError) throw existingError
  if (existingUsage) {
    throw new HttpsError('already-exists', 'Code này đã được kích hoạt trên tài khoản của bạn.')
  }

  // Giới hạn tổng số lượt dùng (tuỳ chọn): thêm "maxUses": N vào code trong
  // GIFT_CODES_JSON. Không khai báo = không giới hạn (hành vi cũ).
  if (Number.isInteger(config.maxUses) && config.maxUses > 0) {
    const { count, error } = await supabase
      .from('gift_code_usage')
      .select('id', { count: 'exact', head: true })
      .eq('code', trimmed)
    if (error) throw error
    if ((count || 0) >= config.maxUses) {
      throw new HttpsError('not-found', 'Gift code này đã hết lượt sử dụng.')
    }
  }

  // Chống double-redeem: insert usage TRƯỚC khi cộng credit. Unique
  // (user_id, code) đảm bảo 2 request song song (double-click, script gửi
  // song song) chỉ 1 request insert thành công — request còn lại nhận lỗi
  // unique-violation (23505) và dừng ở 'already_used', không cộng credit
  // lần 2. Trước đây DB cũ dùng transaction + mảng usedGiftCodes để
  // đạt điều này; unique constraint Postgres thay thế nó.
  const { error: usageError } = await supabase
    .from('gift_code_usage')
    .insert({ user_id: uid, code: trimmed })
  if (usageError) {
    if (usageError.code === '23505') {
      throw new HttpsError('already-exists', 'Code này đã được kích hoạt trên tài khoản của bạn.')
    }
    throw usageError
  }

  // Đọc profile hiện tại để tính hạn Premium (cộng dồn / giữ lifetime).
  const { data: userData, error: profileError } = await supabase
    .from('profiles')
    .select('credits, is_premium, premium_expiry')
    .eq('id', uid)
    .maybeSingle()
  if (profileError) throw profileError
  const profile: any = userData || {}

  let premiumExpiryMs = null
  const update: any = {
    is_premium: true,
    premium_source: 'gift_code',
  }

  // Lifetime = đang isPremium nhưng không có premium_expiry (null thay cho
  // field bị FieldValue.delete() lúc cấp lifetime). Nếu user redeem thêm 1
  // code 'timed', TUYỆT ĐỐI không được set premium_expiry mới — sẽ vô tình
  // hạ cấp tài khoản lifetime thành tài khoản có hạn.
  const isCurrentlyLifetime = profile.is_premium === true && profile.premium_expiry == null

  if (config.type === 'timed' && isCurrentlyLifetime) {
    logWarn('redeemGiftCode', uid, 'User đang Premium lifetime redeem thêm code timed — giữ nguyên lifetime, bỏ qua set premiumExpiry', {
      code: trimmed,
    })
    // Không set update.premium_expiry — giữ nguyên lifetime (vẫn null)
  } else if (config.type === 'timed') {
    // Hết hạn cuối ngày (23:59:59.999) theo Asia/Ho_Chi_Minh, sau config.days ngày
    // Nếu user đang Premium còn hạn, cộng dồn từ hạn hiện tại thay vì reset từ hôm nay
    const VN_OFFSET_MS = 7 * 60 * 60 * 1000
    const currentExpiryMs = profile.premium_expiry ? new Date(profile.premium_expiry).getTime() : NaN
    const baseInstantMs = (Number.isFinite(currentExpiryMs) && currentExpiryMs > Date.now())
      ? currentExpiryMs
      : Date.now()
    const vnBase = new Date(baseInstantMs + VN_OFFSET_MS)
    const endOfDayVnUtcMs = Date.UTC(
      vnBase.getUTCFullYear(),
      vnBase.getUTCMonth(),
      vnBase.getUTCDate() + config.days,
      23, 59, 59, 999
    )
    const expiry = new Date(endOfDayVnUtcMs - VN_OFFSET_MS)
    update.premium_expiry = expiry.toISOString()
    premiumExpiryMs = expiry.getTime()
  } else {
    // Lifetime: xoá hạn (DB cũ cũ: FieldValue.delete()).
    update.premium_expiry = null
  }

  // Cộng dồn credits, không overwrite — tránh mất credits hiện có.
  let creditsTotal = null
  const creditsToAdd = Number.isFinite(config.credits) ? config.credits : 0
  if (creditsToAdd !== 0) {
    const { data: newCredits, error: rpcError } = await supabase
      .rpc('add_credits', { p_user_id: uid, p_amount: creditsToAdd })
    if (rpcError) throw rpcError
    creditsTotal = newCredits
  }

  const { error: updateError } = await supabase
    .from('profiles')
    .update(update)
    .eq('id', uid)
  if (updateError) throw updateError

  await resetAttempts(uid)

  if (creditsTotal === null) {
    try {
      const { data: redeemed } = await supabase
        .from('profiles')
        .select('credits')
        .eq('id', uid)
        .maybeSingle()
      if (redeemed) creditsTotal = redeemed.credits ?? null
    } catch (e: any) {
      logWarn('redeemGiftCode', uid, 'Không đọc được tổng credits sau redeem; redeem vẫn đã ghi nhận', { error: e.message })
    }
  }

  return {
    success: true,
    isPremium: true,
    label:   config.label,
    type:    config.type,
    days:    config.days ?? null,
    premiumExpiryMs,
    creditsAdded: config.credits,
    creditsTotal,
  }
})

export default handler
