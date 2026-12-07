// ============================================================
// Lama Stylers — Auth bằng Supabase (THAY src/services/authService.js)
// Đặt file này vào: src/services/authService.js (ghi đè file cũ,
// sau khi đã backup). Đổi import ở AuthPage.jsx là chạy.
//
// Điểm khác lớn nhất so với bản cũ, và là điểm sửa lỗi đăng nhập:
//  - KHÔNG còn ensureUserDoc() chặn đăng nhập. Profile được tạo TỰ ĐỘNG
//    bằng trigger handle_new_user() trong Postgres khi Auth tạo user.
//    Đăng nhập thành công là trả user về ngay, không await đọc profile.
//  - KHÔNG còn bootstrapUserDoc() gọi tay từ client.
//  - KHÔNG còn signInWithPopup(): Supabase dùng signInWithOAuth +
//    redirect, không bị chặn popup / cookie bên thứ ba.
//  - Lỗi trả về có code rõ ràng, map sang tiếng Việt ở AuthPage.
// ============================================================
import { supabase } from './supabase'
import { trackSignup, trackLogin } from './analyticsService'
import { clearAllCache } from './offlineCache'

export async function register(email, password, name) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { name: name?.trim() || '' },
      // Supabase gửi email xác minh nếu bật "Confirm email" trong
      // Dashboard → Authentication → Providers → Email.
      // Khuyến nghị: TẮT confirm email lúc đầu (giống bản cũ:
      // "không bắt buộc xác minh để dùng app"), bật lại sau khi đã test.
      emailRedirectTo: `${window.location.origin}/`,
    },
  })
  if (error) throw error
  // data.user có thể null nếu bật confirm email và chưa xác minh —
  // khi đó UI hiện "kiểm tra email để xác minh", không báo lỗi.
  if (data.user) trackSignup('email')
  return data.user
}

export async function login(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  })
  if (error) throw error
  trackLogin('email')
  return data.user
}

export async function loginWithGoogle() {
  // Redirect thay vì popup: không bị chặn popup, không phụ thuộc
  // cookie bên thứ ba. Sau khi Google cho phép, Supabase redirect
  // về lại app, session tự được khôi phục (detectSessionInUrl: true).
  // Nhớ thêm domain vào Supabase Dashboard → Authentication →
  // URL Configuration → Redirect URLs:
  //   https://<site>.vercel.app/**
  //   http://localhost:5173/**
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/`,
      queryParams: { prompt: 'select_account' },
    },
  })
  if (error) throw error
  // Không return user ở đây: user sẽ có sau redirect, qua
  // onAuthStateChange trong useAuth.
}

export async function resetPassword(email) {
  const clean = (email || '').trim()
  if (!clean) throw new Error('Vui lòng nhập email')
  const { error } = await supabase.auth.resetPasswordForEmail(clean, {
    redirectTo: `${window.location.origin}/reset-password`,
  })
  if (error) throw error
}

export async function logout() {
  const { data } = await supabase.auth.getUser()
  const uid = data?.user?.id
  await supabase.auth.signOut()
  if (uid) clearAllCache(uid).catch(() => {})
}

export async function changePassword(currentPassword, newPassword) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Cần đăng nhập')
  const isGoogleOnly = (user.app_metadata?.providers || []).every((x) => x === 'google')
  if (isGoogleOnly) {
    const err = new Error('Tài khoản Google không thể đổi mật khẩu qua ứng dụng')
    err.code = 'auth/google-no-password'
    throw err
  }
  if (currentPassword) {
    // Xác minh mật khẩu cũ trước khi đổi.
    const { error: verifyError } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword })
    if (verifyError) {
      const err = new Error('Mật khẩu hiện tại không đúng')
      err.code = 'auth/invalid-credential'
      throw err
    }
  }
  const { data, error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) throw error
  return data.user
}

export async function deleteAccount() {
  // Xóa dữ liệu qua server trước (API Vercel deleteAccountData,
  // đã chuyển sang Supabase service_role), rồi mới xóa Auth user.
  // Thứ tự này giữ nguyên như bản cũ: cascade trước,
  // Auth sau — nếu cascade lỗi thì user vẫn đăng nhập lại được.
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Cần đăng nhập')
  const res = await fetch('/api/deleteAccountData', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ data: {} }),
  })
  if (!res.ok) throw new Error('Xóa dữ liệu thất bại, vui lòng thử lại')
  // (v3.1.27) Dọn dữ liệu tách nền khỏi máy: model AI ~53MB + WASM đang
  // nằm trong cache trình duyệt — server đã xoá dữ liệu tài khoản nhưng
  // cache trên máy user thì server không với tới. Best-effort: lỗi thì thôi,
  // không chặn việc xoá tài khoản.
  try {
    const { purgeLocalModelData } = await import('./privacyPurge.js')
    await purgeLocalModelData({ full: true })
  } catch { /* dọn cache lỗi thì bỏ qua */ }
  // Xóa Auth user thật do API Vercel deleteAccountData làm
  // bằng service_role key (supabase.auth.admin chỉ chạy ở server,
  // KHÔNG chạy ở browser). Client chỉ gọi API rồi đăng xuất.
  await supabase.auth.signOut()
}

// Đọc profile 1 lần từ public.profiles.
export async function fetchProfileOnce(uid) {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .single()
  if (error) return null
  return data
}

// Map mã lỗi Supabase sang tiếng Việt (thay authErrorMessages.js).
export function getAuthErrorMessage(error, fallback) {
  const msg = error?.message || ''
  if (/Invalid login credentials/i.test(msg)) return 'Email hoặc mật khẩu không đúng.'
  if (/Email not confirmed/i.test(msg)) return 'Email chưa được xác minh. Kiểm tra hộp thư của bạn.'
  if (/User already registered/i.test(msg)) return 'Email này đã được đăng ký. Thử đăng nhập.'
  if (/Password should be at least/i.test(msg)) return 'Mật khẩu quá ngắn (tối thiểu 6 ký tự).'
  if (/rate limit|too many requests/i.test(msg)) return 'Bạn thử quá nhiều lần. Đợi vài phút rồi thử lại.'
  if (error?.code === 'auth/google-no-password') return 'Tài khoản Google không thể đổi mật khẩu qua ứng dụng'
  if (error?.code === 'auth/missing-password') return 'Vui lòng nhập mật khẩu để xác nhận'
  if (error?.code === 'auth/invalid-credential') return 'Email hoặc mật khẩu không đúng.'
  return fallback || msg || 'Đăng nhập thất bại. Vui lòng thử lại.'
}
