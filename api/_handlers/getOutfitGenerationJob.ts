import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { isStaleJob } from '../_lib/outfit/jobCore.js';

const STALE_MS = 5 * 60_000

// isStaleJob (lib/outfit/jobCore, thuần JS) đọc job.updatedAt/createdAt dạng
// DB cũ Timestamp ({ toDate() }). Supabase trả ISO string nên bọc lại
// bằng shim toDate() để stale detection giữ nguyên logic cũ.
function toTimestampShim(iso: any) {
  return iso ? { toDate: () => new Date(iso) } : undefined
}

const handler = withAuth(async ({ auth, data }: any) => {
  const { uid } = auth
  const { jobId } = data || {}
  if (typeof jobId !== 'string' || !/^[A-Za-z0-9_-]{10,80}$/.test(jobId)) throw new HttpsError('invalid-argument', 'Mã job không hợp lệ')

  // eslint-disable-next-line prefer-const -- job được gán lại khi refresh sau khi xóa job cũ.
  let { data: job, error } = await supabase
    .from('outfit_generation_jobs')
    .select('*')
    .eq('id', jobId)
    .single()
  if (error || !job) throw new HttpsError('not-found', 'Không tìm thấy yêu cầu tạo outfit')
  if (job.user_id !== uid) throw new HttpsError('permission-denied', 'Không có quyền')

  const jobForStale = {
    ...job,
    uid: job.user_id,
    updatedAt: toTimestampShim(job.updated_at),
    createdAt: toTimestampShim(job.created_at),
  }
  if (isStaleJob(jobForStale, Date.now(), STALE_MS)) {
    // Thay DB cũ runTransaction: đọc lại rồi update có điều kiện —
    // chỉ đánh failed khi job vẫn đang queued/processing.
    const { data: current } = await supabase
      .from('outfit_generation_jobs')
      .select('status')
      .eq('id', jobId)
      .single()
    if (current && ['queued', 'processing'].includes(current.status)) {
      await supabase
        .from('outfit_generation_jobs')
        .update({
          status: 'failed', phase: 'failed', progress: 100,
          message: 'Tác vụ xử lý quá thời gian. Lượt chưa bị trừ; vui lòng tạo lại.',
          error_code: 'stale-job',
        })
        .eq('id', jobId)
        .in('status', ['queued', 'processing'])
    }
    // Xóa lock của job này (nếu lock thuộc về jobId), lỗi thì bỏ qua.
    try {
      await supabase
        .from('generation_locks')
        .delete()
        .eq('id', `${uid}_generateOutfits`)
        .eq('job_id', jobId)
    } catch (_: any) { /* ignore */ }
    const { data: refreshed } = await supabase
      .from('outfit_generation_jobs')
      .select('*')
      .eq('id', jobId)
      .single()
    if (refreshed) job = refreshed
  }

  return {
    jobId, status: job.status, phase: job.phase || job.status,
    progress: Number(job.progress || 0), message: job.message || '',
    count: job.count || 0, outfitIds: job.outfit_ids || [],
    contextFallback: job.context_fallback === true,
    errorCode: job.error_code || null,
  }
})

export default handler
