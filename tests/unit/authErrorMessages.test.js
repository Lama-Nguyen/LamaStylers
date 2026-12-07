import { describe, expect, it } from 'vitest'
import { getAuthErrorMessage } from '../../src/services/authErrorMessages'

describe('getAuthErrorMessage', () => {
  it('explains invalid Supabase configuration', () => {
    expect(getAuthErrorMessage(
      { code: 'auth/invalid-api-key' },
      'fallback',
    )).toContain('VITE_SUPABASE_URL')

    expect(getAuthErrorMessage(
      { message: 'API key not valid. Please pass a valid API key.' },
      'fallback',
    )).toContain('VITE_SUPABASE_ANON_KEY')
  })

  it('preserves known authentication messages and fallback behavior', () => {
    expect(getAuthErrorMessage({ code: 'auth/invalid-email' }, 'fallback'))
      .toBe('Email không hợp lệ')
    expect(getAuthErrorMessage({ code: 'auth/unknown-error' }, 'fallback'))
      .toBe('fallback')
  })

  it('explains Supabase Auth session verification errors', () => {
    expect(getAuthErrorMessage(
      { code: 'appCheck/recaptcha-error' },
      'fallback',
    )).toContain('Supabase Auth')
    expect(getAuthErrorMessage(
      { message: 'reCAPTCHA Enterprise assessment failed' },
      'fallback',
    )).toContain('Site URL')
  })
})
