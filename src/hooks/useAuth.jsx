// ============================================================
// Lama Stylers — useAuth bằng Supabase (THAY src/hooks/useAuth.jsx)
// Đặt file này vào: src/hooks/useAuth.jsx (ghi đè, sau khi backup).
//
// Điểm sửa so với bản cũ:
//  - Không còn poll 5 phút, không còn fetchProfileOnce(fromServer)
//    chạy nền sau login, không còn bootstrapUserDoc().
//  - Profile đọc 1 lần từ public.profiles, rồi subscribe realtime
//    bằng Supabase Realtime (postgres_changes) — chỉ cho Premium,
//    giống logic cũ (Free không cần realtime).
//  - Đăng nhập xong là setLoading(false) ngay, không chờ profile.
//    Nếu profile chưa kịp tạo (trigger chạy chậm 1 nhịp), dùng
//    profile nháp và đọc lại sau 1s, không báo lỗi đăng nhập.
// ============================================================
import { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react'
import { supabase } from '../services/supabase'
import { isPremiumExpired } from '../services/giftCodeService'
import { checkInactivityPurge, recordActivity } from '../services/privacyPurge'

const AuthContext = createContext(null)

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const channelRef = useRef(null)
  const wardrobeChannelRef = useRef(null)

  // Chuẩn hóa profile: thêm alias camelCase để code UI cũ
  // (profile.isPremium, profile.avatarUrl, ...) vẫn chạy.
  const normalizeProfile = (d) => {
    if (!d) return d
    return {
      ...d,
      isPremium: d.is_premium,
      premiumExpiry: d.premium_expiry,
      premiumSource: d.premium_source,
      premiumPackage: d.premium_package,
      premiumActivatedAt: d.premium_activated_at,
      bodyMeasurements: d.body_measurements,
      avatarUrl: d.avatar_url,
      avatarPublicId: d.avatar_public_id,
      lastCreditDate: d.last_credit_date,
      firstUploadCredited: d.first_upload_credited,
      missionClaims: d.mission_claims,
      lastActiveAt: d.last_active_at,
    }
  }

  const fetchProfile = useCallback(async (uid) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .single()
    if (error) {
      console.warn('fetchProfile lỗi:', error.message)
      return null
    }
    const norm = normalizeProfile(data)
    setProfile(norm)
    return norm
  }, [])

  const startRealtime = useCallback((uid) => {
    if (channelRef.current) supabase.removeChannel(channelRef.current)
    channelRef.current = supabase
      .channel(`profile:${uid}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` },
        (payload) => setProfile(normalizeProfile(payload.new))
      )
      .subscribe()
    // (v3.1.27) Đồng bộ TỦ ĐỒ tức thì — chỉ Premium. Trước đây realtime
    // chỉ theo dõi bảng profiles (credit/trạng thái/tên) nên "tủ đồ đồng
    // bộ tức thì" chưa đúng với tủ đồ thật. Giờ mọi thay đổi trên
    // clothing_items của user (thêm/sửa/xoá — kể cả từ thiết bị khác) đều
    // bắn event để WardrobePage tải lại ngay, không cần tải lại trang.
    if (wardrobeChannelRef.current) supabase.removeChannel(wardrobeChannelRef.current)
    wardrobeChannelRef.current = supabase
      .channel(`wardrobe:${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'clothing_items', filter: `user_id=eq.${uid}` },
        () => {
          try { window.dispatchEvent(new Event('lama:wardrobeChanged')) } catch { /* ignore */ }
        }
      )
      .subscribe()
  }, [])

  const stopRealtime = useCallback(() => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current)
      channelRef.current = null
    }
    if (wardrobeChannelRef.current) {
      supabase.removeChannel(wardrobeChannelRef.current)
      wardrobeChannelRef.current = null
    }
  }, [])

  useEffect(() => {
    let mounted = true

    // (v3.1.27) Dọn dữ liệu tách nền nếu lâu không dùng app: quá 90 ngày
    // không mở app thì model AI ~53MB trong cache trình duyệt tự xoá.
    // Best-effort, không chặn khởi động.
    checkInactivityPurge().then((r) => {
      if (r?.status === 'purged') console.info('[privacy] đã dọn dữ liệu tách nền do lâu không dùng app')
    }).catch(() => {})

    // Khôi phục session hiện có (nếu có).
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      const u = data?.session?.user ?? null
      setUser(u ? { ...u, uid: u.id } : null)
      if (u) {
        recordActivity()
        // Không chặn setLoading: đọc profile nền.
        fetchProfile(u.id).then((p) => {
          if (p?.is_premium) startRealtime(u.id)
        })
      }
      setLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return
      const u = session?.user ?? null
      stopRealtime()
      setUser(u ? { ...u, uid: u.id } : null)
      if (!u) {
        setProfile(null)
        setLoading(false)
        return
      }
      setLoading(false)
      // Profile tạo bằng trigger, có thể chậm 1 nhịp sau signUp.
      // Thử đọc, nếu chưa có thì đọc lại sau 1s, vẫn không chặn UI.
      let p = await fetchProfile(u.id)
      if (!p) {
        setProfile({ id: u.id, email: u.email, name: u.user_metadata?.name || '', credits: 0, is_premium: false })
        setTimeout(() => fetchProfile(u.id), 1000)
      } else if (p.is_premium) {
        startRealtime(u.id)
      }
    })

    return () => {
      mounted = false
      listener.subscription.unsubscribe()
      stopRealtime()
    }
  }, [fetchProfile, startRealtime, stopRealtime])

  // Supabase tự lưu session trong localStorage, không cần
  // Giữ hàm này để AuthPage cũ vẫn chạy (Supabase dùng localStorage session).
  const setRememberMe = useCallback(async () => {}, [])

  const refreshProfile = useCallback(async () => {
    if (!user) return null
    return fetchProfile(user.id)
  }, [user, fetchProfile])

  const applyGiftCodeReceipt = useCallback((receipt) => {
    if (!user || receipt?.success !== true) return null
    const expiryIso = receipt.premiumExpiryMs ? new Date(receipt.premiumExpiryMs).toISOString() : null
    setProfile((current) => ({
      ...(current || {}),
      is_premium: true, isPremium: true,
      premium_expiry: expiryIso, premiumExpiry: expiryIso,
      premium_source: 'gift_code', premiumSource: 'gift_code',
      credits: receipt.creditsTotal ?? current?.credits ?? 0,
    }))
    return profile
  }, [user, profile])

  const isPremium = profile?.is_premium === true && !isPremiumExpired(profile?.premium_expiry)
  const credits = profile?.credits ?? 0

  return (
    <AuthContext.Provider value={{ user, profile, loading, refreshProfile, applyGiftCodeReceipt, isPremium, credits, setRememberMe }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
