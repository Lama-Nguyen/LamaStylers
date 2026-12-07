import { supabase } from './supabaseAdmin.js';
import { RATE_LIMITS, VIETNAM_TZ } from './constants.js';

// rateLimits — Supabase (bảng public.rate_limits).
// Giữ nguyên API cũ để các caller (analyzeClothing, editOutfit,
// generateOutfits, generateStyleInsight, grantBonusGeneration) không đổi:
//   checkRateLimitOnly(userId, action, isPremium)
//   checkAndConsumeRateLimit(userId, action, isPremium)
//   refundRateLimit(userId, action)
//   getVietnamDateKey()
//   getLimit(action, isPremium) — nay export thêm (generateOutfits-background
//   đã import nó từ trước nhưng bản DB cũ chưa export).
//
// Map field DB cũ → Supabase (bảng rate_limits: id text PK,
// user_id uuid, count int, expires_at timestamptz):
//   doc id `${userId}_${action}_${dateKey}` giữ nguyên (grantBonusGeneration
//   và các caller khác dùng đúng format này).
//   used → count, expiresAt → expires_at.
// DB cũ runTransaction → đọc rồi upsert tuần tự (có check tường minh).




function getVietnamDateKey() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: VIETNAM_TZ,
  })
  return formatter.format(new Date())
}

function getLimit(action: any, isPremium: any = false) {
  const limits = (RATE_LIMITS as any)[action]
  if (!limits) return isPremium ? 20 : 10
  return isPremium ? (limits.premium ?? null) : (limits.free || 5)
}

function docId(userId: any, action: any, dateKey: any) {
  return `${userId}_${action}_${dateKey}`
}

function expiry28h() {
  return new Date(Date.now() + 28 * 3600 * 1000).toISOString()
}

async function checkRateLimitOnly(userId: any, action: any, isPremium: any = false) {
  const limit   = getLimit(action, isPremium)
  if (limit === null) return { allowed: true, used: 0, limit: null, remaining: null }
  const dateKey = getVietnamDateKey()
  const { data, error } = await supabase
    .from('rate_limits')
    .select('count')
    .eq('id', docId(userId, action, dateKey))
    .maybeSingle()
  if (error) throw error
  const used = data?.count || 0
  return { allowed: used < limit, used, limit, remaining: Math.max(0, limit - used) }
}

async function checkAndConsumeRateLimit(userId: any, action: any, isPremium: any = false) {
  const limit   = getLimit(action, isPremium)
  if (limit === null) return { allowed: true, used: 0, limit: null }
  const dateKey = getVietnamDateKey()
  const id = docId(userId, action, dateKey)

  const { data, error } = await supabase
    .from('rate_limits')
    .select('count')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  const used = data?.count || 0
  if (used >= limit) return { allowed: false, used, limit }

  const { error: upsertError } = await supabase
    .from('rate_limits')
    .upsert({ id, user_id: userId, count: used + 1, expires_at: expiry28h() }, { onConflict: 'id' })
  if (upsertError) throw upsertError
  return { allowed: true, used: used + 1, limit }
}

async function refundRateLimit(userId: any, action: any) {
  const dateKey = getVietnamDateKey()
  const id = docId(userId, action, dateKey)

  const { data, error } = await supabase
    .from('rate_limits')
    .select('count')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return
  const used = data.count || 0
  if (used <= 0) return

  const { error: updateError } = await supabase
    .from('rate_limits')
    .update({ count: used - 1 })
    .eq('id', id)
  if (updateError) throw updateError
}

export { checkRateLimitOnly, checkAndConsumeRateLimit, refundRateLimit, getVietnamDateKey, getLimit };
