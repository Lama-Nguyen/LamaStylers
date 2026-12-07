import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { checkRateLimitOnly } from '../_lib/rateLimits.js';
import { randomUUID } from 'node:crypto';

async function readIsPremium(uid: any) {
  const { data, error } = await supabase.from('profiles').select('is_premium, premium_expiry').eq('id', uid).single()
  if (error || !data) return false
  const expiry = data.premium_expiry ? new Date(data.premium_expiry) : null
  const expired = expiry instanceof Date && !isNaN(expiry.getTime()) && expiry < new Date()
  return data.is_premium === true && !expired
}

const handler = withAuth(async ({ auth, data }: any) => {
  const { uid } = auth
  if (!data.userId || data.userId !== uid) throw new HttpsError('permission-denied', 'Không có quyền')

  const { data: items, error: itemsErr } = await supabase.from('clothing_items')
    .select('id').eq('user_id', uid).is('deleted_at', null).limit(201)
  if (itemsErr) throw itemsErr
  if (!items || items.length < 2) throw new HttpsError('failed-precondition', 'Cần ít nhất 2 món quần áo để tạo outfit')

  const isPremium = await readIsPremium(uid)
  const rate = await checkRateLimitOnly(uid, 'GENERATE_OUTFITS', isPremium)
  if (!rate.allowed) throw new HttpsError('resource-exhausted', `Đã hết lượt tạo outfit hôm nay (${rate.limit}/ngày). Lượt mới lúc nửa đêm (giờ VN).`)

  // Khóa chống tạo song song qua bảng generation_locks (id text PK).
  // Insert khóa TRƯỚC (trùng PK = đang có yêu cầu khác), rồi mới tạo job;
  // nếu tạo job lỗi thì nhả khóa. Hết hạn thì takeover bằng update có
  // điều kiện expires_at <= now (chỉ 1 bên thắng).
  const jobId = randomUUID()
  const lockId = `${uid}_generateOutfits`
  const lockExpiresAt = new Date(Date.now() + 16 * 60_000).toISOString()
  const { error: lockErr } = await supabase.from('generation_locks')
    .insert({ id: lockId, user_id: uid, job_id: jobId, expires_at: lockExpiresAt })
  if (lockErr && lockErr.code !== '23505') throw lockErr
  if (lockErr) {
    const { data: taken, error: takeErr } = await supabase.from('generation_locks')
      .update({ user_id: uid, job_id: jobId, expires_at: lockExpiresAt })
      .eq('id', lockId).lte('expires_at', new Date().toISOString()).select('id')
    if (takeErr) throw takeErr
    if (!Array.isArray(taken) || taken.length === 0) {
      throw new HttpsError('already-exists', 'Đang có yêu cầu tạo outfit khác. Vui lòng chờ.')
    }
  }

  // outfit_generation_jobs.id là uuid (không còn auto-id DB cũ);
  // isPremium không có cột trong bảng này nên không lưu — background
  // function đọc lại từ profiles khi xử lý.
  const { error: jobErr } = await supabase.from('outfit_generation_jobs')
    .insert({ id: jobId, user_id: uid, status: 'queued', progress: 0, phase: 'queued' })
  if (jobErr) {
    await supabase.from('generation_locks').delete().eq('id', lockId).eq('job_id', jobId)
    throw jobErr
  }
  return { jobId, status: 'queued' }
})

export default handler
