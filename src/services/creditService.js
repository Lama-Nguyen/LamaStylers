import { callApi } from './callApi'

// Chỉ giữ các loại grant mà backend grantCredits.js THỰC SỰ hỗ trợ.
// (invite_friend/watch_ad đã bị xoá — trước đây định nghĩa nhưng không UI
// nào gọi và backend cũng không support 2 type này, xem FIX_NOTES.md mục I9.)
export const CREDIT_GRANTS = {
  daily_login:   2,
  first_upload:  3,
}

// Chat HaVy: Free có quota/ngày; Premium không bị quota nội bộ chặn.
// Phải khớp HAVY_QUOTA trong api/havySuggestOutfit.ts.
export const HAVY_FREE_DAILY_QUOTA = 15

// ── Grant (server-only) ───────────────────────────────────────────────────────
// Client KHÔNG ghi credits trực tiếp — RLS chặn.
// Dùng API Vercel grantCredits để server cộng bằng service_role.

export const claimDailyLoginCredits = async (_uid) => {
  try {
    const result = await callApi('grantCredits', { type: 'daily_login' }, { retry: false })
    return {
      granted: !!result.granted,
      amount: result.amount ?? CREDIT_GRANTS.daily_login,
      creditsTotal: result.creditsTotal,
      reason: result.reason,
    }
  } catch (e) {
    console.error('claimDailyLoginCredits lỗi:', e)
    return { granted: false, error: e.message }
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

// Trước đây có deductCredits() ở đây gọi api/deductCredits —
// đã xoá cả 2 phía (client lẫn hàm server) vì 0 nơi trong src/ còn gọi (chat
// Hạ Vy chuyển sang trừ credit atomic ngay trong server transaction, rồi sau
// đó bỏ hẳn cơ chế credit khỏi chat — Hạ Vy giờ chỉ còn phụ thuộc hạn mức
// tin/ngày). CREDIT_COSTS cũng đã xoá cùng lý do — không hành động nào còn
// thực sự trừ theo bảng giá đó.

// ── Nhiệm vụ nhận credit (user tự bấm nhận) ───────────────────────────────────
export const fetchMissions = () => callApi('missions', { action: 'list' }, { retry: false })

export const claimMission = async (missionId) => {
  const result = await callApi('missions', { action: 'claim', missionId }, { retry: false })
  if (result?.granted && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('lama:refreshProfile'))
  }
  return result
}
