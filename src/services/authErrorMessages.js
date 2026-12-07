export const AUTH_ERROR_MESSAGES = {
  'auth/email-already-in-use': 'Email này đã được đăng ký',
  'auth/invalid-email': 'Email không hợp lệ',
  'auth/weak-password': 'Mật khẩu phải có ít nhất 6 ký tự',
  'auth/user-not-found': 'Tài khoản không tồn tại',
  'auth/wrong-password': 'Mật khẩu sai',
  'auth/too-many-requests': 'Thử lại quá nhiều lần, hãy chờ vài phút',
  'auth/operation-not-allowed': 'Tính năng này đã bị tắt',
  'permission-denied': 'Không có quyền lưu dữ liệu tài khoản. Vui lòng thử lại hoặc liên hệ hỗ trợ.',
  'auth/google-no-password': 'Tài khoản Google không thể đổi mật khẩu qua ứng dụng',
  'auth/missing-password': 'Vui lòng nhập mật khẩu để xác nhận',
  'auth/invalid-credential': 'Email hoặc mật khẩu không đúng',
  'auth/invalid-login-credentials': 'Email hoặc mật khẩu không đúng',
  'auth/user-disabled': 'Tài khoản này đã bị vô hiệu hoá. Vui lòng liên hệ hỗ trợ.',
  'auth/network-request-failed': 'Không có kết nối mạng. Kiểm tra internet rồi thử lại.',
  'auth/popup-closed-by-user': 'Bạn đã đóng cửa sổ đăng nhập Google.',
  'auth/cancelled-popup-request': 'Đang có một cửa sổ đăng nhập khác. Vui lòng thử lại.',
  'auth/popup-blocked': 'Trình duyệt đã chặn cửa sổ đăng nhập Google. Hãy cho phép popup rồi thử lại (nếu đang mở trong Zalo/Facebook, hãy mở bằng Chrome/Safari).',
  'auth/unauthorized-domain': 'Tên miền này chưa được cấp phép đăng nhập. Vui lòng liên hệ hỗ trợ.',
  'auth/account-exists-with-different-credential': 'Email này đã đăng ký bằng cách khác. Hãy đăng nhập bằng email/mật khẩu.',
  'auth/requires-recent-login': 'Vì lý do bảo mật, vui lòng đăng nhập lại rồi thử tiếp.',
  'auth/internal-error': 'Lỗi hệ thống đăng nhập. Vui lòng thử lại sau.',
  'auth/missing-email': 'Vui lòng nhập email',
}

export function getAuthErrorMessage(error, fallback) {
  const isInvalidApiKey =
    error?.code === 'auth/invalid-api-key' ||
    /api[_ ]key[_ ]invalid|api key not valid/i.test(error?.message ?? '')

  if (isInvalidApiKey) {
    return 'Cấu hình Supabase trên website không hợp lệ. Chủ ứng dụng cần cập nhật VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY.'
  }

  if (/app.?check|re.?captcha/i.test(`${error?.code ?? ''} ${error?.message ?? ''}`)) {
    return 'Không xác minh được phiên đăng nhập. Chủ ứng dụng cần kiểm tra cấu hình Supabase Auth (Site URL / Redirect URLs).'
  }

  return AUTH_ERROR_MESSAGES[error?.code] || fallback
}
