import { createClient } from '@supabase/supabase-js';

// ============================================================
// Lama Stylers — Supabase Admin client cho Vercel Functions
// (client Supabase cho Vercel Functions)
// Env cần có trên Vercel (KHÔNG đưa vào frontend, KHÔNG commit):
//   SUPABASE_URL=https://<project-ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=<service_role key, chỉ server>
//   SUPABASE_ANON_KEY=<anon key> (dùng để verify JWT, xem withAuth)
//
// Không còn file JSON service account 2,3KB như hệ auth cũ,
// không còn lỗi private_key bị hỏng format khi copy-paste.
// Chỉ 2 biến env, ngắn gọn.
// ============================================================


const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const ANON_KEY = process.env.SUPABASE_ANON_KEY

// KHÔNG throw lúc import: test unit chỉ import helper (vd CSV export)
// sẽ chết oan nếu throw ở đây, và cold-start cũng nên trả lỗi 500 rõ
// ràng ở request thay vì crash cả function. Dùng placeholder để
// import thành công; gọi Supabase thật khi thiếu env sẽ lỗi ở runtime
// và withAuth trả 500 với thông báo rõ.
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.warn(
    'Thiếu Supabase server config: cần SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY ' +
    'trong Vercel Environment Variables.'
  )
}
const _url = SUPABASE_URL || 'https://placeholder.supabase.co'
const _serviceKey = SERVICE_ROLE_KEY || 'placeholder-service-role-key'

// supabaseAdmin: bypass RLS, chỉ dùng ở server.
// Dùng cho: đọc/ghi profiles (credits/isPremium), jobs, rate_limits,
// transactions, webhook SePay, cleanup, delete account...
const supabaseAdmin = createClient(_url, _serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

// supabaseAnon: dùng để verify JWT của user (auth.getUser(token)).
// Không bypass RLS.
// QUAN TRỌNG (v3.1.8): chỉ tạo khi SUPABASE_ANON_KEY thật sự được set.
// Trước đây thiếu key thì client vẫn được tạo với 'placeholder-anon-key'
// (luôn truthy) → withAuth luôn dùng nó để verify → Auth server từ chối
// mọi token → mọi API cần đăng nhập đều 401 "Phiên đăng nhập đã hết hạn"
// ngay cả sau khi đăng nhập Google mới. Khi anon key thiếu, để null để
// withAuth fallback sang supabaseAdmin (service_role cũng verify được JWT).
const supabaseAnon = ANON_KEY
  ? createClient(_url, ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } })
  : null

export { supabaseAdmin as supabase, supabaseAdmin, supabaseAnon };
