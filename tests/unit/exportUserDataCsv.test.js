import { afterAll, describe, expect, it, vi } from 'vitest'


import {  _internals  } from '../../api/_handlers/exportUserData.ts'

afterAll(() => vi.restoreAllMocks())

describe('exportUserData CSV safety', () => {
  it('quotes fields, escapes embedded quotes, and neutralizes spreadsheet formulas', () => {
    expect(_internals.csvCell('hello,"world"')).toBe('"hello,""world"""')
    expect(_internals.csvCell('=HYPERLINK("https://attacker.invalid")'))
      .toBe('"\'=HYPERLINK(""https://attacker.invalid"")"')
  })

  it('includes feedback records in the CSV export', () => {
    const csv = _internals.buildExportCSV({
      export_date: '2026-11-25T00:00:00.000Z',
      user_account: null,
      clothing_items: [],
      outfits: [],
      outfit_feedback: [],
      feedbacks: [{ id: 'f1', type: 'bug', content: 'Example feedback', email: 'user@example.test', createdAt: 'today' }],
      style_history: [],
      transactions: [],
    })
    expect(csv).toContain('=== USER FEEDBACK ===')
    expect(csv).toContain('"f1","bug","Example feedback","user@example.test","today"')
  })
})
