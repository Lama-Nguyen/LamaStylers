import { withAuth, supabase } from '../_lib/withAuth.js';
import { checkRateLimitOnly } from '../_lib/rateLimits.js';

// Migrated to Supabase: profiles read via supabase, quota via
// './lib/rateLimits' (checkRateLimitOnly) — lib/rateLimits.js is
// itself migrated to the rate_limits table (id = `${uid}_${action}_${dateKey}`, count).



const vercelHandler = withAuth(async (request: any) => {
  const { uid } = request.auth

  // Đọc isPremium + kiểm tra expiry (giống readIsPremium trong generateOutfits)
  let isPremium = false
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('is_premium, premium_expiry')
      .eq('id', uid)
      .single()
    if (!error && data) {
      const expiry = data.premium_expiry ? new Date(data.premium_expiry) : null
      const expired = expiry instanceof Date && !Number.isNaN(expiry.getTime()) && expiry < new Date()
      isPremium = data.is_premium === true && !expired
    }
  } catch (e: any) {
    // Fallback Free nếu không đọc được — không chặn luồng
  }

  const [analyzeStatus, outfitStatus] = await Promise.all([
    checkRateLimitOnly(uid, 'ANALYZE_CLOTHING',  isPremium),
    checkRateLimitOnly(uid, 'GENERATE_OUTFITS', isPremium),
  ])

  return { analyzeClothing: analyzeStatus, generateOutfits: outfitStatus }
})


export default vercelHandler
