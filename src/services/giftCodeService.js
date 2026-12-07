import { callApi } from './callApi'

export async function redeemGiftCode(code) {
  return callApi('redeemGiftCode', { code }, { timeout: 15_000, retry: false })
}

export function isPremiumExpired(expiry) {
  if (!expiry) return false
  // Supabase trả ISO string.
  const ts = expiry?.toDate?.() || (typeof expiry === 'string' || typeof expiry === 'number' ? new Date(expiry) : expiry)
  return ts instanceof Date && !isNaN(ts) && ts < new Date()
}
