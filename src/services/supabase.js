// ============================================================
// Lama Stylers — Supabase client.
// Đặt file này vào: src/services/supabase.js
// Auth và dữ liệu dùng Supabase duy nhất trong dự án này.
// song song, rồi mới xóa hẳn, xem README.md).
//
// Env cần có (Vercel → Settings → Environment Variables,
// và .env.local khi chạy local):
//   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
//   VITE_SUPABASE_ANON_KEY=<anon public key>
// KHÔNG BAO GIỜ đưa SERVICE_ROLE_KEY vào frontend. Service role
// chỉ ở API Vercel, xem api/_lib/supabaseAdmin.ts
// ============================================================
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  // Nếu thiếu env thì báo lỗi rõ ràng (không chạy tiếp trong im lặng):
  // thiếu config thì dừng rõ ràng, không để app chạy nửa vời rồi
  // lỗi muộn ở đăng nhập / lưu dữ liệu.
  throw new Error(
    'Thiếu Supabase config. Set VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY ' +
    'trong Vercel Environment Variables (và .env.local khi chạy local).'
  )
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    // Lưu session trong localStorage, tự refresh token.
    // Supabase lưu session trong localStorage mặc định.
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

// Helper: lấy user hiện tại (đã đăng nhập) — dùng thay cho auth.currentUser.
export const getCurrentUser = async () => {
  const { data, error } = await supabase.auth.getUser()
  if (error) return null
  return data?.user ?? null
}

// Helper: lấy access token để gọi API Vercel.
export const getAccessToken = async () => {
  const { data } = await supabase.auth.getSession()
  return data?.session?.access_token ?? null
}
