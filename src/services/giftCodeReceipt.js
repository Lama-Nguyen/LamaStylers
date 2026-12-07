/**
 * Build a local profile patch only from a successful, server-produced redeem
 * receipt. This keeps the UI responsive when an immediate Supabase profile
 * read is stale or unavailable; Supabase remains the durable source of truth.
 */
export function buildGiftCodeProfilePatch(receipt) {
  if (receipt?.success !== true || receipt?.isPremium !== true) return null

  const expiryMs = receipt.premiumExpiryMs
  if (expiryMs !== null && (!Number.isFinite(expiryMs) || expiryMs <= 0)) return null

  const expiryIso = expiryMs === null ? null : new Date(expiryMs).toISOString()
  const patch = {
    isPremium: true, is_premium: true,
    premiumSource: 'gift_code', premium_source: 'gift_code',
    premiumExpiry: expiryIso, premium_expiry: expiryIso,
  }

  const credits = Number(receipt.creditsTotal)
  if (Number.isSafeInteger(credits) && credits >= 0) patch.credits = credits

  return patch
}
