// (v3.1.15) Resume job phối đồ sau khi thoát trang/reload (xem
// OutfitsPage.jsx): pollOutfitJob + resumeOutfitJob. Mock toàn bộ
// network (callApi / Supabase / background function) vì đây là test
// logic resume, không phải test mạng.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  callApi: vi.fn(),
  invokeBackgroundFunction: vi.fn(),
  getGeminiApiKey: vi.fn(() => null),
  supabaseFrom: vi.fn(),
}))

vi.mock('../../src/services/callApi', () => ({
  callApi: mocks.callApi,
  invokeBackgroundFunction: mocks.invokeBackgroundFunction,
}))
vi.mock('../../src/services/apiKeyService', () => ({
  getGeminiApiKey: mocks.getGeminiApiKey,
}))
vi.mock('../../src/services/supabase', () => ({
  supabase: { from: mocks.supabaseFrom },
}))

import { pollOutfitJob, resumeOutfitJob } from '../../src/services/outfitService'

const UID = 'user-1'
const JOB = 'job_123456789'

function mockCompletedOutfits(rows) {
  mocks.supabaseFrom.mockReturnValue({
    select: () => ({
      in: () => ({
        eq: () => Promise.resolve({ data: rows, error: null }),
      }),
    }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.invokeBackgroundFunction.mockResolvedValue(null)
})

describe('resumeOutfitJob', () => {
  it('throws "Tác vụ đã hết hạn." when the job started more than 30 minutes ago, without any network call', async () => {
    await expect(
      resumeOutfitJob(UID, JOB, null, null, null, Date.now() - 31 * 60_000),
    ).rejects.toThrow('Tác vụ đã hết hạn.')
    expect(mocks.callApi).not.toHaveBeenCalled()
    expect(mocks.invokeBackgroundFunction).not.toHaveBeenCalled()
  })

  it('polls a fresh job to completion and returns the mapped outfits', async () => {
    mocks.callApi.mockResolvedValue({
      status: 'completed',
      progress: 100,
      message: 'Xong',
      outfitIds: ['o1'],
      count: 1,
    })
    mockCompletedOutfits([{ id: 'o1', title: 'Dạo phố', item_images: ['u1'] }])

    const result = await resumeOutfitJob(UID, JOB, null, null, null, Date.now() - 60_000)

    expect(result.outfits).toHaveLength(1)
    expect(result.outfits[0].routeName).toBe('Dạo phố')
    expect(result.outfits[0].itemImages).toEqual(['u1'])
    expect(result.jobId).toBe(JOB)
    expect(mocks.callApi).toHaveBeenCalledWith(
      'getOutfitGenerationJob',
      { jobId: JOB },
      expect.objectContaining({ timeout: 30_000, retry: false }),
    )
  }, 15_000)

  it('pollOutfitJob throws AbortError carrying the jobId when the signal is already aborted', async () => {
    const signal = AbortSignal.abort()
    await expect(pollOutfitJob(UID, JOB, null, signal, 30 * 60_000, null))
      .rejects.toMatchObject({ name: 'AbortError', jobId: JOB })
  })
})
