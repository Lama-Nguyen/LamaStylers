/**
 * missionsCore — nhiệm vụ nhận credit (server là nguồn sự thật).
 *
 * Quy tắc: user phải TỰ bấm nhận. Server kiểm tra tiến độ thật trong
 * Supabase (không tin client) rồi cộng credit; mỗi nhiệm vụ chỉ nhận
 * được 1 lần (daily: 1 lần/ngày theo giờ VN). Idempotent — retry không
 * cộng đôi (cờ "đã nhận" được đọc lại ngay trước khi cộng).
 *
 * Map field (bảng profiles):
 *   missionClaims → mission_claims (jsonb), lastCreditDate → last_credit_date,
 *   firstUploadCredited → first_upload_credited, bodyMeasurements →
 *   body_measurements, credits giữ nguyên.
 *   users/{uid} → profiles.id = uid; clothing_items/outfits: user_id = uid,
 *   soft-delete loại deleted_at is not null.
 *   FieldValue.increment(n) → supabase.rpc('add_credits', { p_user_id, p_amount })
 *   (RPC nguyên tử trong 01_schema.sql).
 *   runTransaction → đọc lại + check tường minh rồi gọi RPC + update cờ,
 *   tuần tự, có check tường minh.
 *
 * Dependency injection ({ supabase, getDateKey }) để test được mà không
 * cần Supabase thật. Chữ ký cũ ({ db, FieldValue, getDateKey }) đã bỏ —
 * 2 caller duy nhất (missions.js, grantCredits.js) đã đổi theo.
 */

const MISSIONS = [
  {
    id: 'daily_login', kind: 'daily', reward: 2, target: 1,
    title: 'Điểm danh hôm nay',
    description: 'Nhận credit miễn phí mỗi ngày (reset 00:00 giờ VN).',
  },
  {
    id: 'first_upload', kind: 'once', reward: 3, target: 1, progress: 'wardrobe',
    title: 'Thêm món đồ đầu tiên',
    description: 'Thêm 1 món đồ vào tủ đồ.',
  },
  {
    id: 'wardrobe_5', kind: 'once', reward: 3, target: 5, progress: 'wardrobe',
    title: 'Tủ đồ 5 món',
    description: 'Có ít nhất 5 món đồ trong tủ.',
  },
  {
    id: 'first_outfit', kind: 'once', reward: 3, target: 1, progress: 'outfits',
    title: 'Tạo outfit đầu tiên',
    description: 'Để AI tạo hoặc bạn tự lưu 1 outfit.',
  },
  {
    id: 'profile_body', kind: 'once', reward: 2, target: 1, progress: 'profile',
    title: 'Nhập số đo cơ thể',
    description: 'Điền ít nhất 1 số đo (chiều cao, cân nặng, ngực, eo, mông) trong hồ sơ.',
  },
  {
    id: 'weekly_outfits_3', kind: 'weekly', reward: 5, target: 3, progress: 'outfits_week',
    title: 'Phối 3 outfit trong tuần',
    description: 'Tạo hoặc lưu 3 outfit trong tuần này (reset vào thứ 2).',
  },
  {
    id: 'weekly_upload_3', kind: 'weekly', reward: 5, target: 3, progress: 'wardrobe_week',
    title: 'Thêm 3 món mới trong tuần',
    description: 'Thêm 3 món đồ vào tủ trong tuần này (reset vào thứ 2).',
  },
  {
    id: 'weekly_havy_3', kind: 'weekly', reward: 4, target: 3, progress: 'havy_week',
    title: 'Trò chuyện với Hạ Vy 3 ngày trong tuần',
    description: 'Chat với Hạ Vy vào 3 ngày khác nhau trong tuần này (reset vào thứ 2).',
  },
  // (v3.1.13) Cột mốc chuỗi điểm danh — nhiệm vụ tiếp diễn giữ chân user
  // (yêu cầu 01/12/2026): streak ngày đã có sẵn (daily_login_streak), thêm
  // 2 cột mốc thưởng lớn để có mục tiêu dài hạn ngoài điểm danh hằng ngày.
  {
    id: 'streak_7', kind: 'once', reward: 10, target: 7, progress: 'streak',
    title: 'Chuỗi điểm danh 7 ngày',
    description: 'Điểm danh 7 ngày liên tiếp — thưởng lớn +10 credit.',
  },
  {
    id: 'streak_30', kind: 'once', reward: 25, target: 30, progress: 'streak',
    title: 'Chuỗi điểm danh 30 ngày',
    description: 'Điểm danh 30 ngày liên tiếp — thưởng lớn +25 credit.',
  },
]

// Nâng cấp 29/11/2026 — nhiệm vụ tuần + streak điểm danh:
// - Tuần tính từ thứ 2 00:00 giờ VN (weekStartKey), reset vào thứ 2 sau.
// - Streak điểm danh lưu trong mission_claims (jsonb): daily_login_streak
//   (số ngày liên tiếp) + daily_login_streak_date (ngày nhận gần nhất).
//   Thưởng điểm danh: 2 cơ bản, +1 khi streak >= 3 ngày, +2 khi >= 7 ngày
//   (tối đa 4/ngày) — vẫn nhỏ, đúng kinh tế credit hiện có.
// SỬA LỖI (test 29/11/2026): bản đầu dùng `${dateKey}T00:00:00+07:00` rồi
// getUTCDay()/toISOString() — 00:00 giờ VN = 17:00 UTC hôm TRƯỚC nên thứ
// trong tuần và ngày hôm qua đều lệch 1 (vd. thứ 2 30/11 bị tính là CN 29/11,
// streak điểm danh không bao giờ nối được). Sửa sang toán lịch thuần trên
// chuỗi YYYY-MM-DD bằng Date.UTC — không phụ thuộc múi giờ máy chủ.
function addDaysKey(dateKey: any, days: any) {
  const [y, m, d] = String(dateKey).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function weekStartKey(dateKey: any) {
  const [y, m, d] = String(dateKey).split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = CN, của đúng ngày lịch đó
  const mondayOffset = (day + 6) % 7 // số ngày lùi về thứ 2
  return addDaysKey(dateKey, -mondayOffset)
}

function createMissionService({ supabase, getDateKey }: any) {
  const byId = Object.fromEntries(MISSIONS.map((m: any) => [m.id, m]))

  async function readProfile(uid: any) {
    const { data, error } = await supabase
      .from('profiles')
      .select('credits, last_credit_date, first_upload_credited, mission_claims, body_measurements')
      .eq('id', uid)
      .maybeSingle()
    if (error) throw error
    return data // null nếu chưa có profile
  }

  async function countWardrobe(uid: any) {
    // deleteClothing là soft-delete (deleted_at) nên phải loại các món đã xoá.
    const { data, error } = await supabase
      .from('clothing_items')
      .select('id')
      .eq('user_id', uid)
      .is('deleted_at', null)
      .limit(12)
    if (error) throw error
    return (data || []).length
  }

  async function countOutfits(uid: any) {
    const { data, error } = await supabase
      .from('outfits')
      .select('id')
      .eq('user_id', uid)
      .limit(3)
    if (error) throw error
    return (data || []).length
  }

  async function countOutfitsSince(uid: any, sinceIso: any) {
    const { data, error } = await supabase
      .from('outfits')
      .select('id')
      .eq('user_id', uid)
      .gte('created_at', sinceIso)
    if (error) throw error
    return (data || []).length
  }

  async function countWardrobeSince(uid: any, sinceIso: any) {
    const { data, error } = await supabase
      .from('clothing_items')
      .select('id')
      .eq('user_id', uid)
      .is('deleted_at', null)
      .gte('created_at', sinceIso)
    if (error) throw error
    return (data || []).length
  }

  async function countHavyDaysSince(uid: any, weekStart: any) {
    // havy_quota có 1 row / user / ngày (date_key) nên đếm row = đếm ngày chat.
    const { data, error } = await supabase
      .from('havy_quota')
      .select('date_key')
      .eq('user_id', uid)
      .gte('date_key', weekStart)
    if (error) throw error
    return new Set((data || []).map((r: any) => r.date_key)).size
  }

  // Streak điểm danh hiện tại (để hiển thị): ngày streak gần nhất phải là
  // hôm nay hoặc hôm qua, nếu không streak đã đứt → hiển thị 0.
  function currentStreak(userData: any, dateKey: any) {
    const claims = userData?.mission_claims || {}
    const streak = Number(claims.daily_login_streak) || 0
    const last = claims.daily_login_streak_date
    if (!streak || !last) return 0
    if (last === dateKey || last === addDaysKey(dateKey, -1)) return streak
    return 0
  }

  function hasBody(userData: any) {
    const m = userData?.body_measurements
    if (!m || typeof m !== 'object') return false
    return ['height', 'weight', 'chest', 'waist', 'hips'].some((k: any) => typeof m[k] === 'number' && m[k] > 0)
  }

  function isClaimed(m: any, userData: any, dateKey: any) {
    if (m.id === 'daily_login') return userData.last_credit_date === dateKey
    if (m.id === 'first_upload') return userData.first_upload_credited === true
    if (m.kind === 'weekly') return userData.mission_claims?.[m.id] === weekStartKey(dateKey)
    return !!userData.mission_claims?.[m.id]
  }

  async function progressFor(uid: any, userData: any, needed: any, dateKey: any) {
    const out: any = {}
    if (needed.has('wardrobe')) out.wardrobe = await countWardrobe(uid)
    if (needed.has('outfits'))  out.outfits  = await countOutfits(uid)
    if (needed.has('profile'))  out.profile  = hasBody(userData) ? 1 : 0
    // (v3.1.13) Tiến độ cột mốc chuỗi = streak điểm danh hiện tại.
    if (needed.has('streak'))   out.streak   = currentStreak(userData, dateKey || getDateKey())
    if (needed.has('outfits_week') || needed.has('wardrobe_week') || needed.has('havy_week')) {
      const weekStart = weekStartKey(dateKey || getDateKey())
      const sinceIso = `${weekStart}T00:00:00+07:00`
      if (needed.has('outfits_week'))  out.outfits_week  = await countOutfitsSince(uid, sinceIso)
      if (needed.has('wardrobe_week')) out.wardrobe_week = await countWardrobeSince(uid, sinceIso)
      if (needed.has('havy_week'))     out.havy_week     = await countHavyDaysSince(uid, weekStart)
    }
    return out
  }

  function currentOf(m: any, p: any) {
    if (!m.progress) return m.target // daily_login: luôn hoàn thành, chỉ cần bấm nhận
    return Math.min(p[m.progress] ?? 0, m.target)
  }

  async function listMissions(uid: any) {
    const data = await readProfile(uid)
    if (!data) return { missions: [], credits: 0 }
    const dateKey = getDateKey()
    const needed = new Set(MISSIONS.filter((m: any) => m.progress && !isClaimed(m, data, dateKey)).map((m: any) => m.progress))
    const p = await progressFor(uid, data, needed, dateKey)

    const missions = MISSIONS.map((m: any) => {
      const claimed = isClaimed(m, data, dateKey)
      const current = claimed ? m.target : currentOf(m, p)
      const status = claimed ? 'claimed' : current >= m.target ? 'claimable' : 'locked'
      const entry: any = {
        id: m.id, kind: m.kind, title: m.title, description: m.description,
        reward: m.reward,
        target: m.target, current, status,
      }
      if (m.id === 'daily_login') {
        // (v3.1.13) Thưởng hiển thị = thưởng sẽ nhận khi bấm (nối streak),
        // không phải thưởng của streak hiện tại: trước đây streak 2 hiện 2
        // nhưng bấm nhận được 3. Mô tả cũng nói rõ ngày mai quay lại để nối.
        const streak = currentStreak(data, dateKey)
        const claimedToday = data.last_credit_date === dateKey
        const lastDate = data.mission_claims?.daily_login_streak_date
        const nextStreak = claimedToday ? streak : (lastDate === addDaysKey(dateKey, -1) ? streak + 1 : 1)
        entry.reward = dailyLoginReward(nextStreak)
        entry.streak = streak
        entry.description = claimedToday
          ? `Đã điểm danh hôm nay — chuỗi ${streak} ngày. Quay lại ngày mai để nối chuỗi, thưởng ${dailyLoginReward(streak + 1)} credit.`
          : (streak > 0
            ? `Điểm danh hôm nay để nối chuỗi ${streak} ngày (thưởng ${entry.reward} credit).`
            : 'Nhận credit miễn phí mỗi ngày (reset 00:00 giờ VN). Điểm danh liên tiếp để tăng thưởng: 3 ngày +3, 7 ngày +4.')
      }
      if (m.id === 'streak_7' || m.id === 'streak_30') entry.streak = currentStreak(data, dateKey)
      if (m.kind === 'weekly') entry.weekStart = weekStartKey(dateKey)
      return entry
    })
    return { missions, credits: Number.isFinite(data.credits) ? data.credits : 0 }
  }

  // Thưởng điểm danh theo streak: 2 cơ bản, +1 từ 3 ngày, +2 từ 7 ngày (tối đa 4).
  function dailyLoginReward(streak: any) {
    if (streak >= 7) return 4
    if (streak >= 3) return 3
    return 2
  }

  async function claimMission(uid: any, missionId: any) {
    const m = byId[missionId]
    if (!m) return { granted: false, reason: 'unknown_mission' }

    // Đọc tiến độ NGOÀI bước cộng (tiến độ chỉ tăng; cờ "đã nhận" mới là thứ cần check sát).
    const pre = await readProfile(uid)
    if (!pre) return { granted: false, reason: 'user_not_found' }
    const dateKeyEarly = getDateKey()
    const p = m.progress ? await progressFor(uid, pre, new Set([m.progress]), dateKeyEarly) : {}
    if (currentOf(m, p) < m.target) {
      const c = Number.isFinite(pre.credits) ? pre.credits : 0
      return { granted: false, reason: 'not_completed', creditsTotal: c }
    }

    const dateKey = getDateKey()

    // Đọc lại profile ngay trước khi cộng rồi check cờ "đã nhận" lần nữa —
    // thay cho transaction DB cũ: 2 request claim đồng thời, request
    // thứ 2 đọc lại sau khi request thứ 1 đã ghi cờ sẽ thấy already_claimed.
    // (Vẫn còn cửa sổ race nhỏ nếu 2 request đọc cùng lúc trước khi bên nào
    // kịp ghi — chấp nhận theo hướng sequential của migration; xem báo cáo.)
    const data = await readProfile(uid)
    if (!data) return { granted: false, reason: 'user_not_found' }
    const current = Number.isFinite(data.credits) ? data.credits : 0
    if (isClaimed(m, data, dateKey)) {
      return { granted: false, reason: 'already_claimed', creditsTotal: current }
    }

    // Thưởng thực tế: daily_login cộng theo streak, còn lại đúng m.reward.
    let reward = m.reward
    let streakUpdate = null
    if (m.id === 'daily_login') {
      const prevStreak = currentStreak(data, dateKey)
      const lastDate = data.mission_claims?.daily_login_streak_date
      // Hôm qua đã điểm danh → nối streak; còn không thì bắt đầu lại từ 1.
      // (Hôm nay đã nhận thì isClaimed ở trên đã chặn từ trước.)
      const newStreak = lastDate === addDaysKey(dateKey, -1) ? prevStreak + 1 : 1
      reward = dailyLoginReward(newStreak)
      streakUpdate = { daily_login_streak: newStreak, daily_login_streak_date: dateKey }
    }

    // Cộng credit nguyên tử bằng RPC, rồi ghi cờ "đã nhận".
    const { data: newCredits, error: rpcError } = await supabase
      .rpc('add_credits', { p_user_id: uid, p_amount: reward })
    if (rpcError) throw rpcError

    const update: any = {}
    const nextClaims = { ...(data.mission_claims || {}) }
    if (streakUpdate) Object.assign(nextClaims, streakUpdate)
    if (m.id === 'daily_login') {
      update.last_credit_date = dateKey
      update.mission_claims = nextClaims
    } else if (m.id === 'first_upload') update.first_upload_credited = true
    else if (m.kind === 'weekly') {
      // Khóa theo tuần (weekStart), không phải theo ngày — tuần sau nhận lại được.
      nextClaims[m.id] = weekStartKey(dateKey)
      update.mission_claims = nextClaims
    } else {
      update.mission_claims = { ...nextClaims, [m.id]: dateKey }
    }

    const { error: updateError } = await supabase
      .from('profiles')
      .update(update)
      .eq('id', uid)
    if (updateError) throw updateError

    const out: any = { granted: true, amount: reward, creditsTotal: newCredits ?? (current + reward), missionId: m.id }
    if (streakUpdate) out.streak = streakUpdate.daily_login_streak
    return out
  }

  return { MISSIONS, listMissions, claimMission }
}

export { MISSIONS, createMissionService };
