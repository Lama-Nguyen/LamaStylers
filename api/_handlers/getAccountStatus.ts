import { withAuth, supabase } from '../_lib/withAuth.js';

// ============================================================
// Lama Stylers — getAccountStatus bằng Supabase
// (THAY vercel/functions/getAccountStatus.js)
// Đặt vào: vercel/functions/getAccountStatus.js (ghi đè, sau khi backup)
// Logic giữ nguyên: đọc credits + Premium bằng Admin (bypass RLS).
// Chỉ đổi: admin.DB cũ() → supabase.from('profiles').
// ============================================================



const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { data: d, error } = await supabase
    .from('profiles')
    .select('credits, is_premium, premium_expiry, premium_source, gender')
    .eq('id', uid)
    .single()

  if (error || !d) return { exists: false }

  const expiryMs = d.premium_expiry ? new Date(d.premium_expiry).getTime() : null
  return {
    exists: true,
    credits: Number.isFinite(d.credits) ? d.credits : 0,
    isPremium: d.is_premium === true,
    premiumExpiryMs: expiryMs,
    premiumSource: d.premium_source || null,
    gender: ['male', 'female', 'other'].includes(d.gender) ? d.gender : null,
  }
})

export default handler
