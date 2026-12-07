import { describe, it, expect } from 'vitest'
import {  claimDecision, stableOutfitId, isStaleJob  } from '../../api/_lib/outfit/jobCore.ts'

const stamp = ms => ({ toDate: () => new Date(ms) })

describe('outfit generation job core', () => {
  it('only lets the owner claim a queued job once; retries and cross-user calls do not claim it again', () => {
    const queued = { uid: 'owner', status: 'queued' }
    expect(claimDecision(queued, 'owner')).toBe('claimed')
    expect(claimDecision({ ...queued, status: 'processing' }, 'owner')).toBe('duplicate')
    expect(claimDecision({ ...queued, status: 'completed' }, 'owner')).toBe('duplicate')
    expect(claimDecision(queued, 'attacker')).toBe('missing')
    expect(claimDecision(null, 'owner')).toBe('missing')
  })

  it('resumes a stale processing job (worker killed at the 60s limit), expires a very old one, duplicates a fresh one', () => {
    const now = Date.now()
    const iso = (ms) => new Date(ms).toISOString()
    const base = { user_id: 'owner', status: 'processing' }
    // Mới cập nhật 30s trước: worker có thể vẫn đang chạy → duplicate.
    expect(claimDecision({ ...base, updated_at: iso(now - 30_000), created_at: iso(now - 60_000) }, 'owner', now)).toBe('duplicate')
    // Không cập nhật 80s, mới tạo 100s trước: worker chết chắc → resume.
    expect(claimDecision({ ...base, updated_at: iso(now - 80_000), created_at: iso(now - 100_000) }, 'owner', now)).toBe('resume')
    // Không cập nhật 80s nhưng đã tạo hơn 4 phút trước: hết lượt thử → expired.
    expect(claimDecision({ ...base, updated_at: iso(now - 80_000), created_at: iso(now - 5 * 60_000) }, 'owner', now)).toBe('expired')
    // Không có timestamp: không kết luận được worker chết → duplicate (an toàn).
    expect(claimDecision({ ...base }, 'owner', now)).toBe('duplicate')
  })

  it('uses deterministic outfit IDs on retries and rejects invalid indexes/job IDs', () => {
    expect(stableOutfitId('job_123456789', 0)).toBe('job_123456789_0')
    expect(stableOutfitId('job_123456789', 0)).toBe(stableOutfitId('job_123456789', 0))
    expect(() => stableOutfitId('x', 0)).toThrow('Invalid idempotency key')
    expect(() => stableOutfitId('job_123456789', 21)).toThrow('Invalid idempotency key')
  })

  it('marks only old queued/processing jobs stale; terminal jobs stay terminal', () => {
    const now = 100_000_000
    expect(isStaleJob({ status: 'processing', updatedAt: stamp(now - 20_000_000) }, now)).toBe(true)
    expect(isStaleJob({ status: 'queued', createdAt: stamp(now - 20_000_000) }, now)).toBe(true)
    expect(isStaleJob({ status: 'processing', updatedAt: stamp(now - 1_000) }, now)).toBe(false)
    expect(isStaleJob({ status: 'completed', updatedAt: stamp(now - 20_000_000) }, now)).toBe(false)
  })
})
