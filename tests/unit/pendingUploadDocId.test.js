import { describe, expect, it } from 'vitest'
import { pendingUploadDocId } from '../../src/services/pendingUploadDocId.js'

// Test cũ dùng doc path để kiểm tra —
// đã bỏ khi chuyển sang Supabase (pending_uploads là bảng Postgres,
// id là text, không còn doc path).
describe('pendingUploadDocId', () => {
  it('encodes Cloudinary folder separators as one valid ID', () => {
    const publicId = 'lama_stylers/user_test/clothing/sample123'
    const id = pendingUploadDocId(publicId)

    expect(id).toBe('lama_stylers%2Fuser_test%2Fclothing%2Fsample123')
  })

  it('rejects an empty or missing public ID', () => {
    expect(() => pendingUploadDocId('')).toThrow(TypeError)
    expect(() => pendingUploadDocId(null)).toThrow(TypeError)
  })
})
