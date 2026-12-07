import { describe, expect, it } from 'vitest'

import {  detectMimeType  } from '../../api/_lib/imageMime.ts'

describe('analyzeClothing image MIME detection', () => {
  it('preserves PNG and WebP MIME types from base64 data URLs', () => {
    expect(detectMimeType('data:image/png;base64,AAAA')).toEqual({
      mimeType: 'image/png',
      isDetected: true,
    })
    expect(detectMimeType('data:image/webp;base64,AAAA')).toEqual({
      mimeType: 'image/webp',
      isDetected: true,
    })
  })

  it('normalizes image/jpg and reports unsupported or stripped MIME as undetected', () => {
    expect(detectMimeType('data:image/jpg;base64,AAAA')).toEqual({
      mimeType: 'image/jpeg',
      isDetected: true,
    })
    expect(detectMimeType('AAAA')).toEqual({
      mimeType: 'image/jpeg',
      isDetected: false,
    })
    expect(detectMimeType('data:image/svg+xml;base64,AAAA')).toEqual({
      mimeType: 'image/jpeg',
      isDetected: false,
    })
  })
})
