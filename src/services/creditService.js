import { callApi } from './callApi'

// Chỉ giữ các loại grant mà backend grantCredits.js THỰC SỰ hỗ trợ.
// (invite_friend/watch_ad đã bị xoá — trước đây định nghĩa nhưng không UI
// nào gọi và backend cũng không support 2 type này, xem FIX_NOTES.md mục I9.)
export const CREDIT_GRANTS = {
  daily_login:   2,
  first_upload:  3,
}

// Quota chat HaVy hàng ngày — PHẢI khớp HAVY_QUOTA trong
// netlify/functions/havySuggestOutfit.js (server là nguồn thật, số này chỉ
// dùng làm fallback hiển thị phía client trước khi sync xong).
export const HAVY_FREE_DAILY_QUOTA    = 15
export const HAVY_PREMIUM_DAILY_QUOTA = 100

// ── Grant (server-only) ───────────────────────────────────────────────────────
// Client KHÔNG ghi credits trực tiếp — Firestore rules chặn.
// Dùng Netlify Function grantCredits để server cộng qua Admin SDK.

export const claimDailyLoginCredits = async (_uid) => {
  try {
    const result = await callApi('grantCredits', { type: 'daily_login' }, { retry: false })
    return { granted: !!result.granted, amount: CREDIT_GRANTS.daily_login }
  } catch (e) {
    console.error('claimDailyLoginCredits lỗi:', e)
    return { granted: false }
  }
}

export const checkAndGrantFirstUpload = async (_uid) => {
  try {
    const result = await callApi('grantCredits', { type: 'first_upload' }, { retry: false })
    // Báo AuthProvider tải lại profile để badge credit cập nhật ngay
    if (result.granted && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('lama:refreshProfile'))
    }
    return !!result.granted
  } catch (e) {
    console.error('checkAndGrantFirstUpload lỗi:', e)
    return false
  }
}

// Trước đây có deductCredits() ở đây gọi netlify/functions/deductCredits.js —
// đã xoá cả 2 phía (client lẫn hàm server) vì 0 nơi trong src/ còn gọi (chat
// Hạ Vy chuyển sang trừ credit atomic ngay trong server transaction, rồi sau
// đó bỏ hẳn cơ chế credit khỏi chat — Hạ Vy giờ chỉ còn phụ thuộc hạn mức
// tin/ngày). CREDIT_COSTS cũng đã xoá cùng lý do — không hành động nào còn
// thực sự trừ theo bảng giá đó.
