// Đã migrate sang Supabase: job row có user_id (không còn uid DB cũ) và
// timestamp dạng ISO string (không còn DB cũ Timestamp với .toDate()).
// Các hàm dưới đây chấp nhận cả 2 shape để tương thích ngược.

// Worker chết chắc sau ngần này không cập nhật (function limit là 60s).
const RESUME_STALE_MS = 70_000
// Không resume job đã tạo quá lâu — để nó failed rõ ràng thay vì thử mãi.
const RESUME_MAX_AGE_MS = 4 * 60_000

function claimDecision(job: any, uid: any, now: any = Date.now()) {
  if (!job || (job.user_id ?? job.uid) !== uid) return 'missing'
  if (job.status === 'queued') return 'claimed'
  if (job.status === 'processing') {
    // (v3.1.34) RESUME: worker trước có thể đã bị Vercel kill ở giới hạn
    // 60s giữa chừng gọi AI (job kẹt ở 35% "AI đang phối đồ" — đã xảy ra
    // thật 02:12 ngày 02/12). Job 'processing' mà không cập nhật quá
    // RESUME_STALE_MS thì worker đó chết chắc → invocation mới được nhận
    // lại job và chạy lại từ đầu (idempotent nhờ stableOutfitId).
    // Quá RESUME_MAX_AGE_MS từ lúc tạo thì không resume nữa → 'expired'
    // để handler đánh failed luôn thay vì để user chờ tới stale 5 phút.
    const updatedMs = toMs(job.updated_at ?? job.updatedAt)
    if (updatedMs > 0 && now - updatedMs > RESUME_STALE_MS) {
      const createdMs = toMs(job.created_at ?? job.createdAt) || updatedMs
      return now - createdMs > RESUME_MAX_AGE_MS ? 'expired' : 'resume'
    }
  }
  return 'duplicate'
}

function stableOutfitId(jobId: any, index: any) {
  if (!/^[A-Za-z0-9_-]{10,80}$/.test(String(jobId)) || !Number.isInteger(index) || index < 0 || index > 20) {
    throw new Error('Invalid idempotency key')
  }
  return `${jobId}_${index}`
}

function toMs(value: any) {
  if (value == null) return 0
  if (typeof value === 'number') return value
  if (typeof value === 'string') {
    const ms = new Date(value).getTime()
    return Number.isFinite(ms) ? ms : 0
  }
  if (value instanceof Date) return value.getTime()
  if (typeof value.toDate === 'function') {
    const d = value.toDate()
    return d instanceof Date ? d.getTime() : 0
  }
  return 0
}

function isStaleJob(job: any, now: any = Date.now(), staleMs = 30 * 60_000) {
  if (!job || !['queued', 'processing'].includes(job.status)) return false
  const ts = toMs(job.updated_at ?? job.updatedAt)
    || toMs(job.started_at ?? job.startedAt)
    || toMs(job.created_at ?? job.createdAt)
  return ts > 0 && now - ts > staleMs
}

export { claimDecision, stableOutfitId, isStaleJob, RESUME_STALE_MS, RESUME_MAX_AGE_MS };
