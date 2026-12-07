import { describe, expect, it } from 'vitest'
import crypto from 'node:crypto'

import {  createCloudinarySignature  } from '../../api/_lib/cloudinarySignature.ts'

describe('Cloudinary upload signatures', () => {
  it('signs exactly supported upload fields in alphabetical order', () => {
    const params = {
      folder: 'avatars',
      timestamp: '1700000000',
      public_id: 'user-123',
      overwrite: 'true',
    }
    const expected = crypto.createHash('sha1')
      .update('folder=avatars&overwrite=true&public_id=user-123&timestamp=1700000000secret')
      .digest('hex')

    expect(createCloudinarySignature(params, 'secret')).toBe(expected)
  })

  it('does not silently filter or add an unsupported max_bytes parameter', () => {
    const supported = {
      folder: 'avatars', timestamp: '1700000000',
      public_id: 'user-123', overwrite: 'true',
    }
    const withUnknownField = { ...supported, max_bytes: '10485760' }
    expect(createCloudinarySignature(withUnknownField, 'secret'))
      .not.toBe(createCloudinarySignature(supported, 'secret'))
  })

  it('rejects missing API secrets', () => {
    expect(() => createCloudinarySignature({ timestamp: '1' }, '')).toThrow(TypeError)
  })
})
