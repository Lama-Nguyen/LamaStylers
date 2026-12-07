import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';

// (v3.1.33) Hủy tác vụ tạo outfit đang kẹt: đánh job thành 'failed' +
// nhả generation lock để user tạo lại ngay, thay vì chờ stale detection
// (5 phút) hay deadline poll (30 phút). Chỉ chủ job mới hủy được; job
// đã xong/thất bại thì coi như đã hủy (idempotent).
const handler = withAuth(async ({ auth, data }: any) => {
  const { uid } = auth
  const { jobId } = data || {}
  if (typeof jobId !== 'string' || !/^[A-Za-z0-9_-]{10,80}$/.test(jobId))
    throw new HttpsError('invalid-argument', 'Mã job không hợp lệ')

  const { data: job, error } = await supabase
    .from('outfit_generation_jobs')
    .select('id, user_id, status')
    .eq('id', jobId)
    .single()
  if (error || !job) throw new HttpsError('not-found', 'Không tìm thấy yêu cầu tạo outfit')
  if (job.user_id !== uid) throw new HttpsError('permission-denied', 'Không có quyền')

  if (['queued', 'processing'].includes(job.status)) {
    await supabase.from('outfit_generation_jobs').update({
      status: 'failed', phase: 'failed', progress: 100,
      message: 'Đã hủy tạo outfit.',
      error_code: 'cancelled',
    }).eq('id', jobId).in('status', ['queued', 'processing'])
    try {
      await supabase.from('generation_locks').delete()
        .eq('id', `${uid}_generateOutfits`).eq('job_id', jobId)
    } catch (_: any) { /* ignore — khóa tự hết hạn */ }
  }
  return { cancelled: true, jobId }
})

export default handler
