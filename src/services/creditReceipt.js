export function applyCreditsTotalToProfile(profile, creditsTotal) {
  if (!Number.isSafeInteger(creditsTotal) || creditsTotal < 0) return profile
  return { ...(profile || {}), credits: creditsTotal }
}

// Gộp trạng thái đọc từ server (getAccountStatus) vào profile. Chỉ ghi đè các field
// server-owned (credits/isPremium/premiumExpiry...), giữ nguyên phần còn lại.
export function applyAccountStatusToProfile(profile, status) {
  if (!status?.exists) return profile
  const next = { ...(profile || {}) }
  if (Number.isSafeInteger(status.credits) && status.credits >= 0) next.credits = status.credits
  next.isPremium = status.isPremium === true
  next.is_premium = next.isPremium
  if (status.premiumExpiryMs == null) { delete next.premiumExpiry; delete next.premium_expiry }
  else { const iso = new Date(status.premiumExpiryMs).toISOString(); next.premiumExpiry = iso; next.premium_expiry = iso }
  if (status.premiumSource) { next.premiumSource = status.premiumSource; next.premium_source = status.premiumSource }
  if (status.gender && !next.gender) next.gender = status.gender
  return next
}
