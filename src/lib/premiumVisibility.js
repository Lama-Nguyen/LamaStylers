// premiumVisibility — cổng hiển thị luồng mua Premium.
//
// TẠM ẨN trên bản deploy công khai (SePay chưa cấu hình — xem api/sepayWebhook.ts):
// webhook SePay không có SEPAY_WEBHOOK_SECRET / SEPAY_API_KEY sẽ trả 401,
// tiền vào tài khoản nhưng Premium không tự kích hoạt. Để tránh bot/quét
// nhầm bấm vào luồng mua chưa dùng được, UI mua Premium chỉ hiện khi:
//   1. chạy ở localhost (127.0.0.1 / [::1]) — để test giao diện nội bộ, hoặc
//   2. biến VITE_ENABLE_PREMIUM_PURCHASE === 'true' (đặt tay ở .env.local
//      hoặc trên Vercel khi SePay đã sẵn sàng).
// Mặc định (không set gì, deploy Vercel công khai): ẨN.
// Nhập mã quà tặng (GiftCodeInput) KHÔNG bị cổng này chặn — nó đổi credit,
// không đi qua SePay.
export function isPremiumPurchaseEnabled() {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ENABLE_PREMIUM_PURCHASE === 'true') {
      return true
    }
  } catch {
    // import.meta.env không có trong một số môi trường test — bỏ qua.
  }
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const host = window.location.hostname
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return true
    }
  }
  return false
}
