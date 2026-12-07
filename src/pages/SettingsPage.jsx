import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { getAccessToken } from '../services/supabase'
import { useAuth } from '../hooks/useAuth.jsx'
import { logout, changePassword, deleteAccount, getAuthErrorMessage } from '../services/authService'
import BodyMeasurementsForm from '../components/wardrobe/BodyMeasurementsForm'
import { getGeminiApiKey, testApiKeys, saveGeminiKey, loadGeminiKey, clearGeminiKey } from '../services/apiKeyService'
import { updateAvatar, updateDisplayName } from '../services/userService'
import { getDeletedItems, restoreClothingItem } from '../services/wardrobeService'
import { API_BASE, callApi } from '../services/callApi'
import { showToast } from '../components/notifications/ToastNotification'
import { MBQRPayment } from '../components/payment/MBQRPayment'
import { SupportAdBlock } from '../components/settings/SupportAdBlock'
import { version as appVersion } from '../../package.json'
import GiftCodeInput from '../components/settings/GiftCodeInput'
import { isPremiumPurchaseEnabled } from '../lib/premiumVisibility'
import { useTheme } from '../hooks/useTheme.jsx'

const PREMIUM_PACKAGES = [
  { id: 'monthly',   name: '1 tháng', price: 25000,  days: 30,  desc: '30 ngày Premium',       popular: false, savings: null  },
  { id: 'quarterly', name: '3 tháng', price: 70000,  days: 92,  desc: '92 ngày · tiết kiệm 7%', popular: false, savings: '7%'  },
  { id: 'yearly',    name: '1 năm',   price: 250000, days: 365, desc: '365 ngày · tiết kiệm 17%', popular: true, savings: '17%' },
]

// (v3.1.29) Quyền lợi Premium — dùng chung cho cả khung "Nâng cấp" (Free)
// và khung "Bạn đang dùng Premium" để user thấy rõ mình được gì.
const PREMIUM_BENEFITS = [
  'Gợi ý outfit từ chính tủ đồ của bạn (AI Phân tích sâu)',
  'Tủ đồ đồng bộ tức thì giữa các thiết bị',
  'Tạo outfit không giới hạn (Free: 5/ngày)',
  'Phân tích đồ không giới hạn (Free: 10/ngày)',
  'Tạo outfit bằng model AI Pro Gemini 2.5',
  'Nhắn Hạ Vy không giới hạn (Free: 15/ngày)',
  'Không xem quảng cáo — nhận thưởng ngay',
  'Ưu tiên hỗ trợ',
]

export default function SettingsPage() {

  const { user, profile, isPremium, refreshProfile, applyGiftCodeReceipt } = useAuth()
  // Đổi màu giao diện (v3.1.45): mặc định bản sáng trắng + xanh dương,
  // đổi lại được sang bản màu gốc (tối, tím/vàng), nhớ lại cho lần mở sau.
  const { theme, setTheme } = useTheme()
  const navigate = useNavigate()
  // Luồng mua Premium tạm ẩn trên deploy công khai (SePay chưa cấu hình) —
  // chỉ hiện ở localhost hoặc khi VITE_ENABLE_PREMIUM_PURCHASE=true.
  // Tài khoản đã Premium vẫn thấy trạng thái của mình.
  const premiumPurchaseEnabled = isPremiumPurchaseEnabled()
  const [searchParams] = useSearchParams()
  const [section, setSection] = useState(() => searchParams.get('section') || null)
  const [pwForm, setPwForm] = useState({ current: '', newPw: '', confirm: '' })
  const [pwError, setPwError] = useState('')
  const [pwSuccess, setPwSuccess] = useState(false)
  const [loading, setLoading] = useState(false)
  const [avatarUploading, setAvatarUploading] = useState(false)
  // (v3.1.16) Đổi tên hiển thị — sửa tên trong thẻ hồ sơ đầu trang Cài đặt.
  const [nameEditing, setNameEditing] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [nameSaving, setNameSaving] = useState(false)
  // (v3.1.33) Profile tải bất đồng bộ — nếu user mở khung đổi tên trước
  // khi profile về, ô nhập sẽ trống. Đồng bộ lại tên hiện tại vào nháp
  // ngay khi profile tải xong (chỉ khi user chưa gõ gì).
  useEffect(() => {
    if (nameEditing && !nameDraft && (profile?.name || user?.user_metadata?.name)) {
      setNameDraft(profile?.name || user?.user_metadata?.name || '')
    }
  }, [nameEditing, nameDraft, profile?.name, user?.user_metadata?.name])
  // "Google Vision API Key" đã bị xoá khỏi UI + service (I1 trong FIX_NOTES.md):
  // trước đây là field nhập liệu nhưng setVisionApiKey/getVisionApiKey là stub
  // rỗng, không backend nào dùng khái niệm "vision key" riêng biệt — user nhập,
  // bấm lưu, không có gì xảy ra. Quyết định: dọn hẳn thay vì giữ scaffolding.
  const [apiKeys, setApiKeys] = useState({ gemini: '' })
  const [apiTestStatus, setApiTestStatus] = useState(null)
  const [apiTestLoading, setApiTestLoading] = useState(false)
  const [apiSaveSuccess, setApiSaveSuccess] = useState(false)
  const [selectedPkg, setSelectedPkg] = useState(null)
  const [showPayment, setShowPayment] = useState(false)
  const [retryKey, setRetryKey]       = useState(0)
  const [exportLoading, setExportLoading] = useState(false)
  const [deletedItems, setDeletedItems] = useState(null)
  const [deletedLoading, setDeletedLoading] = useState(false)
  const [restoringId, setRestoringId] = useState(null)

  useEffect(() => {
    setApiKeys({ gemini: getGeminiApiKey() || '' })

    // Đồng bộ key từ Supabase (đa thiết bị) — nếu có key khác thiết bị đã lưu,
    // ghi đè cache local. Nếu lỗi mạng, giữ nguyên giá trị localStorage.
    if (user?.uid) {
      loadGeminiKey(user.uid).then(key => {
        if (key) setApiKeys(prev => ({ ...prev, gemini: key }))
      })
    }
  }, [user?.uid])

  const handleBuyPremium = (pkg) => {
    // Phòng thủ: không mở modal thanh toán khi luồng mua đang bị ẩn.
    if (!isPremiumPurchaseEnabled()) return
    setSelectedPkg(pkg)
    setShowPayment(true)
  }

  const handlePaymentSuccess = (data) => {
    setShowPayment(false)
    showToast.success(`🎉 Premium ${data?.packageName || selectedPkg?.name} đã được kích hoạt!`)
    setSelectedPkg(null)

  }

  const handleGiftCodeSuccess = async (receipt) => {
    const refreshed = await refreshProfile()
    return applyGiftCodeReceipt(receipt) || refreshed
  }

  const handleCancelPayment = () => {
    setShowPayment(false)
    setSelectedPkg(null)
  }

  const handleLogout = async () => { await logout(); navigate('/') }

  // (v3.1.16) Đổi tên hiển thị: lưu vào profiles.name + đồng bộ auth metadata,
  // rồi refreshProfile để tên mới hiện ngay ở lời chào trang chủ.
  // (v3.1.29) Sau khi lưu, đọc lại profile và đối chiếu tên đã lưu — nếu
  // tên lưu khác tên vừa nhập (từng xảy ra: tên hiển thị bị lỗi ký tự),
  // báo ngay cho user thay vì im lặng.
  const handleSaveDisplayName = async () => {
    const clean = nameDraft.trim().replace(/\s+/g, ' ')
    if (clean.length < 2) {
      showToast.error('Tên hiển thị cần ít nhất 2 ký tự')
      return
    }
    if (clean === (profile?.name || '')) {
      setNameEditing(false)
      return
    }
    setNameSaving(true)
    try {
      await updateDisplayName(user.uid, clean)
      const refreshed = await refreshProfile()
      setNameEditing(false)
      if (refreshed?.name && refreshed.name !== clean) {
        showToast.error(`Tên đã lưu ("${refreshed.name}") khác tên vừa nhập — thử đổi lại tên.`)
      } else {
        showToast.success('✅ Đã đổi tên hiển thị')
      }
    } catch (err) {
      showToast.error(err.message || 'Không thể đổi tên. Thử lại.')
    } finally {
      setNameSaving(false)
    }
  }

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setAvatarUploading(true)
    try {

      await updateAvatar(user.uid, file)
      await refreshProfile()
      showToast.success('✅ Đã cập nhật ảnh đại diện')
    } catch (err) {
      showToast.error(err.message || 'Không thể cập nhật ảnh đại diện')
    } finally {
      setAvatarUploading(false)
    }
  }

  const handleChangePassword = async () => {
    setPwError('')
    if (pwForm.newPw !== pwForm.confirm) return setPwError('Mật khẩu mới không khớp')
    if (pwForm.newPw.length < 6) return setPwError('Mật khẩu cần ít nhất 6 ký tự')
    setLoading(true)
    try {
      await changePassword(pwForm.current, pwForm.newPw)
      setPwSuccess(true)
      setPwForm({ current: '', newPw: '', confirm: '' })
      setTimeout(() => setPwSuccess(false), 3000)
    } catch (e) {

      setPwError(getAuthErrorMessage(e, 'Lỗi. Thử lại.'))
    } finally { setLoading(false) }
  }

  const [deleteModal, setDeleteModal] = useState(false)
  const [deletePw, setDeletePw]       = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [deleteLoading, setDeleteLoading] = useState(false)

  const [delReqTypes, setDelReqTypes]     = useState({ wardrobe: false, payment: false, all: false })
  const [delReqNote, setDelReqNote]       = useState('')
  const [delReqLoading, setDelReqLoading] = useState(false)
  const [delReqSent, setDelReqSent]       = useState(false)

  const handleExportData = async (format = 'json') => {
    setExportLoading(true)
    try {
      const idToken = await getAccessToken()
      const res = await fetch(`${API_BASE}/exportUserData`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ format }),
      })

      if (!res.ok) {
        let message = 'Xuất dữ liệu thất bại. Vui lòng thử lại.'
        try {
          const errBody = await res.json()
          message = errBody?.error?.message || message
        } catch { /* không đọc được body lỗi, giữ message mặc định */ }
        showToast.error(message)
        return
      }

      // Response là file trực tiếp (Content-Disposition), không phải JSON —
      // đúng như comment trong exportUserData.js đã giải thích.
      const disposition = res.headers.get('Content-Disposition') || ''
      const match = disposition.match(/filename="([^"]+)"/)
      const filename = match ? match[1] : `lama_stylers_data.${format}`

      const blob = await res.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)

      showToast.success('Đã tải xuống dữ liệu của bạn ✅')
    } catch (e) {
      showToast.error('Xuất dữ liệu thất bại. Vui lòng thử lại.')
    } finally {
      setExportLoading(false)
    }
  }

  const handleToggleDeletedSection = async () => {
    const opening = section !== 'deleted'
    setSection(opening ? 'deleted' : null)
    if (opening && deletedItems === null) {
      setDeletedLoading(true)
      try {
        const items = await getDeletedItems(user.uid)
        setDeletedItems(items)
      } catch (e) {
        showToast.error('Không tải được danh sách món đã xoá. Vui lòng thử lại.')
        setDeletedItems([])
      } finally {
        setDeletedLoading(false)
      }
    }
  }

  const handleRestore = async (itemId) => {
    setRestoringId(itemId)
    try {
      await restoreClothingItem(itemId)
      setDeletedItems(prev => prev.filter(i => i.id !== itemId))
      showToast.success('Đã khôi phục món đồ vào tủ ✅')
    } catch (e) {
      showToast.error('Khôi phục thất bại. Vui lòng thử lại.')
    } finally {
      setRestoringId(null)
    }
  }

  const handleDelReqToggle = (key) =>
    setDelReqTypes(prev => ({ ...prev, [key]: !prev[key] }))

  const handleSubmitDelReq = async () => {
    if (!Object.values(delReqTypes).some(Boolean)) {
      showToast.error('Vui lòng chọn ít nhất một loại dữ liệu cần xóa')
      return
    }
    setDelReqLoading(true)
    try {
      const { error: delErr } = await supabase.from('deletion_requests').insert({
        user_id: user.uid,
        reason: JSON.stringify({ types: delReqTypes, note: delReqNote.trim(), email: user.email }),
        status: 'pending',
      })
      if (delErr) throw delErr
      setDelReqSent(true)
      showToast.success('Yêu cầu đã gửi! Chúng tôi sẽ xử lý trong 30 ngày làm việc.')

      // Cảnh báo Telegram cho đội vận hành — fire-and-forget, không chặn UI
      // (yêu cầu đã ghi DB thành công rồi, đây chỉ là bước phụ để
      // không ai phải tự kiểm tra định kỳ).
      const selectedTypes = Object.entries(delReqTypes).filter(([, v]) => v).map(([k]) => k)
      callApi('notifyDeletionRequest', { types: selectedTypes, note: delReqNote.trim() }, { retry: false })
        .catch(() => {})
    } catch (e) {
      showToast.error('Gửi yêu cầu thất bại. Vui lòng thử lại.')
    } finally {
      setDelReqLoading(false)
    }
  }

  const handleDeleteAccount = () => {
    setDeleteModal(true)
    setDeletePw('')
    setDeleteError('')
  }
  const confirmDeleteAccount = async () => {
    if (!deletePw.trim()) { setDeleteError('Vui lòng nhập mật khẩu'); return }
    setDeleteLoading(true)
    setDeleteError('')
    try {
      await deleteAccount(deletePw)
      navigate('/')
    } catch (e) {
      console.error('Xoá tài khoản thất bại:', e)

      setDeleteError(getAuthErrorMessage(e, 'Xóa thất bại. Thử lại.'))
      setDeleteLoading(false)
    }
  }

  const handleSaveApiKeys = async () => {
    if (!apiKeys.gemini.trim()) { showToast.error('Vui lòng nhập Gemini API Key'); return }
    try {
      await saveGeminiKey(apiKeys.gemini.trim(), user?.uid)
      setApiSaveSuccess(true)
      setTimeout(() => setApiSaveSuccess(false), 3000)
    } catch (e) {
      showToast.error(e.message || 'Lưu key thất bại. Vui lòng thử lại.')
    }
  }

  const handleClearApiKeys = async () => {
    try {
      await clearGeminiKey(user?.uid)
      setApiKeys(prev => ({ ...prev, gemini: '' }))
      showToast.success('Đã xoá key')
    } catch (e) {
      showToast.error(e.message || 'Xoá key thất bại. Vui lòng thử lại.')
    }
  }

  const handleTestApiKeys = async () => {
    if (!apiKeys.gemini.trim()) { showToast.error('Nhập Gemini API Key trước'); return }
    setApiTestLoading(true)
    setApiTestStatus(null)
    try {
      const result = await testApiKeys(apiKeys.gemini.trim())
      setApiTestStatus(result)
    } catch (e) {
      setApiTestStatus({ valid: false, error: e.message })
    } finally { setApiTestLoading(false) }
  }

  return (
    <div style={{ paddingBottom: 80 }}>
      <div className="page-header animate__animated animate__fadeInDown"><h2>Cài đặt</h2></div>
      <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>

        {}
        <div className="card" style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <label
            htmlFor="avatar-upload-input"
            style={{
              position: 'relative', width: 52, height: 52, flexShrink: 0,
              cursor: avatarUploading ? 'wait' : 'pointer',
              borderRadius: '50%', overflow: 'visible',
            }}
            title="Đổi ảnh đại diện"
          >
            {profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt="Ảnh đại diện"
                style={{
                  width: 52, height: 52, borderRadius: '50%',
                  objectFit: 'cover', display: 'block',
                  opacity: avatarUploading ? 0.5 : 1,
                }}
              />
            ) : (
              <div style={{
                width: 52, height: 52, borderRadius: '50%',
                background: 'linear-gradient(135deg, var(--btn-primary), #F43F5E)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 22, opacity: avatarUploading ? 0.5 : 1,
              }}>
                {profile?.name?.[0]?.toUpperCase() || user?.user_metadata?.name?.[0]?.toUpperCase() || '?'}
              </div>
            )}
            {}
            <div style={{
              position: 'absolute', bottom: -2, right: -2,
              width: 20, height: 20, borderRadius: '50%',
              background: 'var(--accent)', border: '2px solid var(--bg-primary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 10,
            }}>
              {avatarUploading ? '⏳' : '📷'}
            </div>
            <input
              id="avatar-upload-input"
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              disabled={avatarUploading}
              style={{ display: 'none' }}
            />
          </label>
          <div style={{ flex: 1, minWidth: 0 }}>
            {nameEditing ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  value={nameDraft}
                  onChange={e => setNameDraft(e.target.value)}
                  maxLength={50}
                  placeholder="Tên hiển thị mới"
                  autoFocus
                  onKeyDown={e => { if (e.key === 'Enter') handleSaveDisplayName() }}
                  style={{ flex: 1, minWidth: 0, background: 'var(--bg-elevated)', border: '1px solid rgba(var(--accent-rgb),0.4)', borderRadius: 10, padding: '8px 10px', color: 'var(--text-primary)', fontSize: 15, outline: 'none' }}
                />
                <button className="btn-primary" onClick={handleSaveDisplayName} disabled={nameSaving || !nameDraft.trim()}
                  style={{ padding: '8px 12px', fontSize: 14, flexShrink: 0 }}>
                  {nameSaving ? '⏳' : 'Lưu'}
                </button>
                <button onClick={() => setNameEditing(false)} disabled={nameSaving}
                  style={{ background: 'transparent', border: '1px solid rgba(var(--accent-rgb),0.25)', borderRadius: 10, padding: '8px 10px', color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer', flexShrink: 0 }}>
                  Hủy
                </button>
              </div>
            ) : (
              <p style={{ fontWeight: 600, fontSize: 16 }}>{profile?.name || user?.user_metadata?.name || <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>Chưa đặt tên</span>}</p>
            )}
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>{user?.email}</p>
            {!nameEditing && (
              <button
                onClick={() => { setNameDraft(profile?.name || user?.user_metadata?.name || ''); setNameEditing(true) }}
                style={{ background: 'transparent', border: 'none', color: 'var(--accent-light)', fontSize: 13, padding: '4px 0 0', cursor: 'pointer' }}
              >
                ✏️ Đổi tên hiển thị
              </button>
            )}
          </div>
        </div>

        {/* Giao diện (v3.1.45): mặc định bản sáng trắng + xanh dương,
            đổi lại được sang bản màu gốc (tối, tím/vàng). Lựa chọn được
            nhớ lại cho lần mở sau (localStorage). */}
        <div className="card">
          <p style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>🎨 Giao diện</p>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
            Mặc định là bản sáng (trắng + xanh dương). Bạn có thể đổi lại sang bản màu gốc bất cứ lúc nào.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
              style={{
                flex: 1, padding: '12px 8px', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600,
                background: theme === 'light' ? 'var(--btn-primary)' : 'var(--surface-subtle)',
                color: theme === 'light' ? '#fff' : 'var(--text-primary)',
                border: theme === 'light' ? '1px solid var(--btn-primary)' : '1px solid var(--border)',
              }}
            >
              ☀️ Bản sáng
              <span style={{ display: 'block', fontSize: 12, fontWeight: 400, marginTop: 2, opacity: 0.85 }}>Trắng + xanh dương</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('original')}
              aria-pressed={theme === 'original'}
              style={{
                flex: 1, padding: '12px 8px', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600,
                background: theme === 'original' ? '#1C1436' : 'var(--surface-subtle)',
                color: theme === 'original' ? '#FBF7F0' : 'var(--text-primary)',
                border: theme === 'original' ? '1px solid #7C3AED' : '1px solid var(--border)',
              }}
            >
              🌙 Bản gốc
              <span style={{ display: 'block', fontSize: 12, fontWeight: 400, marginTop: 2, opacity: 0.85 }}>Tối, tím + vàng</span>
            </button>
          </div>
        </div>

        {/* Thẻ Nâng cấp Premium: ẩn trên deploy công khai khi SePay chưa
            cấu hình (isPremiumPurchaseEnabled). Tài khoản đã Premium vẫn
            thấy thẻ này để xem trạng thái. */}
        {(premiumPurchaseEnabled || isPremium) && (
        <div className="card" style={{ border: isPremium ? '1px solid rgba(var(--accent-rgb),0.5)' : '1px solid rgba(var(--gold-rgb),0.3)', background: isPremium ? 'rgba(var(--accent-rgb),0.05)' : 'rgba(var(--gold-rgb),0.04)' }}>
          <button style={s.sectionBtn} onClick={() => setSection(section === 'premium' ? null : 'premium')}>
            <span>{isPremium ? '⭐ Premium (đang kích hoạt)' : '👑 Nâng cấp Premium'}</span>
            <span style={{ color: 'var(--gold)' }}>{section === 'premium' ? '▲' : '▼'}</span>
          </button>
          {section === 'premium' && (
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {isPremium ? (
                <div style={{ textAlign: 'center', padding: '12px 0' }}>
                  <p style={{ fontSize: 36, marginBottom: 8 }}>⭐</p>
                  <p style={{ fontWeight: 600, color: 'var(--accent-light)' }}>Bạn đang dùng Premium!</p>
                  <div style={{ textAlign: 'left', maxWidth: 420, margin: '12px auto 0' }}>
                    {PREMIUM_BENEFITS.map(b => (
                      <p key={b} style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 3 }}>✓ {b}</p>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ background: 'rgba(var(--gold-rgb),0.1)', borderRadius: 10, padding: 12, marginBottom: 4 }}>
                    <p style={{ color: 'var(--gold)', fontWeight: 600, marginBottom: 6 }}>✨ Quyền lợi Premium</p>
                    {PREMIUM_BENEFITS.map(b => (
                      <p key={b} style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 3 }}>✓ {b}</p>
                    ))}
                  </div>
                  {PREMIUM_PACKAGES.map(pkg => (
                    <div key={pkg.id} style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '12px 14px', borderRadius: 12,
                      background: pkg.popular ? 'rgba(var(--accent-rgb),0.15)' : 'var(--surface-subtle)',
                      border: pkg.popular ? '2px solid var(--accent)' : '1px solid rgba(var(--accent-rgb),0.15)',
                    }}>
                      <div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <span style={{ fontWeight: 600, fontSize: 15 }}>{pkg.name}</span>
                          {pkg.popular && <span style={{ background: 'var(--btn-primary)', color: '#fff', fontSize: 9, padding: '2px 7px', borderRadius: 50, fontWeight: 700 }}>TỐT NHẤT</span>}
                          {pkg.savings && <span style={{ background: 'rgba(16,185,129,0.2)', color: '#10B981', fontSize: 10, padding: '2px 7px', borderRadius: 50 }}>🔥 -{pkg.savings}</span>}
                        </div>
                        <p style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 2 }}>{pkg.desc}</p>
                        <p style={{ color: 'var(--bg-elevated)', fontSize: 11, marginTop: 1 }}>
                          ~{Math.round(pkg.price / pkg.days).toLocaleString('vi-VN')}đ/ngày
                        </p>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontWeight: 700, fontSize: 17, color: 'var(--accent-light)' }}>{pkg.price.toLocaleString('vi-VN')}đ</span>
                        <button
                          onClick={() => handleBuyPremium(pkg)}
                          disabled={showPayment}
                          style={{
                            background: showPayment && selectedPkg?.id === pkg.id
                              ? 'rgba(var(--accent-rgb),0.3)'
                              : 'linear-gradient(135deg,var(--btn-primary),#F43F5E)',
                            border: 'none', borderRadius: 50, padding: '8px 14px',
                            color: '#fff', fontWeight: 600, fontSize: 13,
                            cursor: showPayment ? 'not-allowed' : 'pointer',
                            opacity: showPayment && selectedPkg?.id !== pkg.id ? 0.45 : 1,
                            minWidth: 52, textAlign: 'center',
                          }}
                        >
                          {showPayment && selectedPkg?.id === pkg.id ? '⏳' : 'Mua'}
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
        )}

        {/* Nhập mã quà tặng — luôn hiển thị, không phụ thuộc luồng mua Premium */}
        <div className="card" style={{ border: '1px solid rgba(var(--accent-rgb),0.4)' }}>
          <GiftCodeInput onSuccess={handleGiftCodeSuccess} />
        </div>

        {}
        <SupportAdBlock />

        {}
        <div className="card" style={{ border: '1px solid rgba(var(--accent-rgb),0.4)' }}>
          <button style={s.sectionBtn} onClick={() => setSection(section === 'api' ? null : 'api')}>
            <span>🔑 API Keys cá nhân</span>
            <span style={{ color: 'var(--accent)' }}>{section === 'api' ? '▲' : '▼'}</span>
          </button>
          {section === 'api' && !isPremium && (
            <div style={{ marginTop: 16, background: 'rgba(var(--gold-rgb),0.1)', border: '1px solid rgba(var(--gold-rgb),0.3)', borderRadius: 8, padding: 14 }}>
              <p style={{ color: 'var(--gold)', fontSize: 13, marginBottom: 8 }}>
                🔑 Nhập Gemini API Key cá nhân để ưu tiên dùng quota của bạn thay vì quota chung.
                ưu tiên hơn server chung.
              </p>
              <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                Gói Free vẫn tạo outfit được bình thường (3 lượt/ngày + 2 lượt xem
                quảng cáo), chỉ là dùng server chung thay vì key riêng của bạn.
              </p>
            </div>
          )}
          {section === 'api' && isPremium && (
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ background: 'rgba(var(--accent-rgb),0.1)', border: '1px solid rgba(var(--accent-rgb),0.3)', borderRadius: 8, padding: 12 }}>
                <p style={{ color: 'var(--accent-light)', fontSize: 12 }}>✦ API Key được đồng bộ riêng tư trong tài khoản của bạn (chỉ bạn đọc được), chỉ gửi lên server AI khi tạo outfit — không dùng cho mục đích khác.</p>
                {}
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
                  ⚠️ Key giờ đồng bộ giữa các thiết bị đăng nhập cùng tài khoản.
                  Hãy tự bảo vệ key của bạn và không lưu key khi dùng chung máy/thiết bị công cộng với người khác.
                </p>
              </div>
              <div>
                <label className="label">Gemini API Key <span style={{ color: 'var(--text-muted)' }}>(tùy chọn — ưu tiên 1, dùng trước server)</span></label>
                <input className="input-field" type="password" placeholder="Dán Gemini API Key của bạn"
                  value={apiKeys.gemini} onChange={e => setApiKeys({ ...apiKeys, gemini: e.target.value })} />
                <p style={{ color: 'var(--text-muted)', fontSize: 11, marginTop: 4 }}>
                  Lấy miễn phí tại <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>aistudio.google.com</a>.
                  Không nhập vẫn dùng AI được — hệ thống tự dùng server Premium.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn-primary" onClick={handleSaveApiKeys} style={{ flex: 1 }}>
                  {apiSaveSuccess ? '✅ Đã lưu!' : '💾 Lưu'}
                </button>
                <button className="btn-secondary" onClick={handleTestApiKeys} disabled={apiTestLoading} style={{ flex: 1 }}>
                  {apiTestLoading ? '⏳...' : '🧪 Test'}
                </button>
              </div>
              {apiKeys.gemini && (
                <button className="btn-secondary" onClick={handleClearApiKeys} style={{ fontSize: 13 }}>
                  🗑️ Xoá key đã lưu
                </button>
              )}
              {apiTestStatus && (
                <div style={{ padding: 10, borderRadius: 8, fontSize: 13,
                  background: apiTestStatus.valid ? 'rgba(16,185,129,0.1)' : 'rgba(244,63,94,0.1)',
                  color: apiTestStatus.valid ? '#10B981' : '#F43F5E',
                  border: `1px solid ${apiTestStatus.valid ? 'rgba(16,185,129,0.3)' : 'rgba(244,63,94,0.3)'}` }}>
                  {apiTestStatus.valid ? '✅ API Key hoạt động tốt!' : `❌ ${apiTestStatus.error}`}
                </div>
              )}
            </div>
          )}
        </div>

        {}
        <div className="card">
          <button style={s.sectionBtn} onClick={() => setSection(section === 'body' ? null : 'body')}>
            <span>📏 Số đo cơ thể</span>
            <span style={{ color: 'var(--accent)' }}>{section === 'body' ? '▲' : '▼'}</span>
          </button>
          {section === 'body' && <div style={{ marginTop: 16 }}><BodyMeasurementsForm isSettings onSaved={() => setSection(null)} /></div>}
        </div>

        {}

        {}
        <div className="card">
          <button style={s.sectionBtn} onClick={() => setSection(section === 'password' ? null : 'password')}>
            <span>🔒 Đổi mật khẩu</span>
            <span style={{ color: 'var(--accent)' }}>{section === 'password' ? '▲' : '▼'}</span>
          </button>
          {section === 'password' && (
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {['current', 'newPw', 'confirm'].map((k, i) => (
                <div key={k}>
                  <label className="label">{['Mật khẩu hiện tại', 'Mật khẩu mới', 'Xác nhận'][i]}</label>
                  <input className="input-field" type="password" value={pwForm[k]}
                    onChange={e => setPwForm(f => ({ ...f, [k]: e.target.value }))} />
                </div>
              ))}
              {pwError && <p className="error-text">{pwError}</p>}
              {pwSuccess && <p style={{ color: '#10B981', fontSize: 13 }}>✓ Đổi mật khẩu thành công!</p>}
              <button className="btn-primary" onClick={handleChangePassword} disabled={loading}>
                {loading ? '...' : 'Đổi mật khẩu'}
              </button>
            </div>
          )}
        </div>

        {}
        <div style={s.card}>
          <button style={s.sectionBtn} onClick={() => setSection(section === 'export' ? null : 'export')}>
            <span>📥 Tải xuống dữ liệu của tôi</span>
            <span style={{ color: 'var(--accent)' }}>{section === 'export' ? '▲' : '▼'}</span>
          </button>

          {section === 'export' && (
            <div style={{ marginTop: 16 }}>
              <p style={{ color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.6, marginBottom: 14 }}>
                Tải xuống toàn bộ dữ liệu tài khoản của bạn (tủ đồ, outfit, thông báo, lịch sử giao dịch...)
                theo quyền được quy định tại Nghị định 13/2023/NĐ-CP.
              </p>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => handleExportData('json')}
                  disabled={exportLoading}
                  style={{
                    flex: 1, background: 'rgba(var(--accent-rgb),0.15)',
                    border: '1px solid rgba(var(--accent-rgb),0.3)', borderRadius: 50,
                    padding: 13, color: 'var(--accent)', fontWeight: 600, fontSize: 14,
                    cursor: 'pointer', opacity: exportLoading ? 0.5 : 1,
                  }}>
                  {exportLoading ? 'Đang tải...' : 'Tải JSON'}
                </button>
                <button
                  onClick={() => handleExportData('csv')}
                  disabled={exportLoading}
                  style={{
                    flex: 1, background: 'rgba(var(--accent-rgb),0.15)',
                    border: '1px solid rgba(var(--accent-rgb),0.3)', borderRadius: 50,
                    padding: 13, color: 'var(--accent)', fontWeight: 600, fontSize: 14,
                    cursor: 'pointer', opacity: exportLoading ? 0.5 : 1,
                  }}>
                  {exportLoading ? 'Đang tải...' : 'Tải CSV'}
                </button>
              </div>
            </div>
          )}
        </div>

        {}
        <div style={s.card}>
          <button style={s.sectionBtn} onClick={handleToggleDeletedSection}>
            <span>🗑️ Đã xoá gần đây (30 ngày)</span>
            <span style={{ color: 'var(--accent)' }}>{section === 'deleted' ? '▲' : '▼'}</span>
          </button>

          {section === 'deleted' && (
            <div style={{ marginTop: 16 }}>
              <p style={{ color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.6, marginBottom: 14 }}>
                Món đồ đã xoá được giữ lại 30 ngày trước khi xoá vĩnh viễn — bạn có thể khôi phục trong thời gian này.
              </p>
              {deletedLoading && (
                <p style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>Đang tải...</p>
              )}
              {!deletedLoading && deletedItems?.length === 0 && (
                <p style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>Không có món đồ nào đã xoá gần đây.</p>
              )}
              {!deletedLoading && deletedItems?.map(item => (
                <div key={item.id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '10px 0', borderBottom: '1px solid rgba(var(--accent-rgb),0.1)',
                }}>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ color: 'var(--text-primary)', fontSize: 14 }}>
                      {item.display_name || item.type || 'Món đồ'}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      Đã xoá: {item.deletedAt?.toDate?.()?.toLocaleDateString('vi-VN') || '—'}
                    </span>
                  </div>
                  <button
                    onClick={() => handleRestore(item.id)}
                    disabled={restoringId === item.id}
                    style={{
                      background: 'rgba(var(--accent-rgb),0.15)', border: '1px solid rgba(var(--accent-rgb),0.3)',
                      borderRadius: 50, padding: '8px 14px', color: 'var(--accent)', fontWeight: 600,
                      fontSize: 13, cursor: 'pointer', opacity: restoringId === item.id ? 0.5 : 1,
                      whiteSpace: 'nowrap',
                    }}>
                    {restoringId === item.id ? 'Đang khôi phục...' : '↩️ Khôi phục'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {}
        <div style={s.card}>
          <button style={s.sectionBtn} onClick={() => setSection(section === 'delreq' ? null : 'delreq')}>
            <span>🛡️ Yêu cầu xóa dữ liệu</span>
            <span style={{ color: 'var(--accent)' }}>{section === 'delreq' ? '▲' : '▼'}</span>
          </button>

          {section === 'delreq' && (
            <div style={{ marginTop: 16 }}>
              {delReqSent ? (
                <div style={{ textAlign: 'center', padding: '20px 0' }}>
                  <p style={{ fontSize: 32, margin: '0 0 8px' }}>✅</p>
                  <p style={{ color: '#10B981', fontWeight: 600 }}>Yêu cầu đã gửi thành công!</p>
                  <p style={{ color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.6 }}>
                    Chúng tôi sẽ xử lý và phản hồi qua email <strong>{user?.email}</strong> trong vòng 30 ngày làm việc.
                  </p>
                  <button onClick={() => { setDelReqSent(false); setDelReqTypes({ wardrobe: false, payment: false, all: false }); setDelReqNote('') }}
                    style={{ marginTop: 12, background: 'none', border: '1px solid rgba(var(--accent-rgb),0.3)', borderRadius: 50, padding: '8px 20px', color: 'var(--accent)', fontSize: 13, cursor: 'pointer' }}>
                    Gửi yêu cầu khác
                  </button>
                </div>
              ) : (
                <>
                  <p style={{ color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.6, marginBottom: 14 }}>
                    Theo quyền của bạn được quy định tại Nghị định 13/2023/NĐ-CP, bạn có thể yêu cầu xóa một phần hoặc toàn bộ dữ liệu.
                    Chọn loại dữ liệu bạn muốn xóa:
                  </p>

                  {}
                  {[
                    { key: 'wardrobe', label: '👔 Toàn bộ tủ đồ & ảnh trang phục', sub: 'Xóa tất cả clothing items, ảnh trên Cloudinary, lịch sử outfit' },
                    { key: 'payment',  label: '💳 Dữ liệu thanh toán & lịch sử giao dịch', sub: 'Xóa hồ sơ Premium, lịch sử thanh toán (ngoại trừ bắt buộc giữ theo luật kế toán)' },
                    { key: 'all',      label: '🗑️ Toàn bộ dữ liệu & tài khoản', sub: 'Xóa tài khoản và mọi dữ liệu liên quan — tương đương "Xóa tài khoản" bên dưới' },
                  ].map(({ key, label, sub }) => (
                    <label key={key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 12, cursor: 'pointer' }}>
                      <input type="checkbox" checked={delReqTypes[key]} onChange={() => handleDelReqToggle(key)}
                        style={{ marginTop: 3, accentColor: 'var(--accent)', flexShrink: 0 }} />
                      <span>
                        <span style={{ color: 'var(--text-primary)', fontSize: 14 }}>{label}</span>
                        <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: 12, marginTop: 2 }}>{sub}</span>
                      </span>
                    </label>
                  ))}

                  {}
                  <textarea
                    placeholder="Mô tả thêm yêu cầu của bạn (tùy chọn)..."
                    value={delReqNote}
                    onChange={e => setDelReqNote(e.target.value)}
                    rows={3}
                    style={{
                      width: '100%', marginTop: 4, marginBottom: 14,
                      background: 'rgba(var(--accent-rgb),0.06)', border: '1px solid rgba(var(--accent-rgb),0.2)',
                      borderRadius: 12, padding: '10px 14px', color: 'var(--text-primary)',
                      fontSize: 13, resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box',
                    }}
                  />

                  <button
                    onClick={handleSubmitDelReq}
                    disabled={delReqLoading || !Object.values(delReqTypes).some(Boolean)}
                    style={{
                      width: '100%', background: 'rgba(var(--accent-rgb),0.15)',
                      border: '1px solid rgba(var(--accent-rgb),0.3)', borderRadius: 50,
                      padding: 13, color: 'var(--accent)', fontWeight: 600, fontSize: 14,
                      cursor: 'pointer',
                      opacity: (!Object.values(delReqTypes).some(Boolean) || delReqLoading) ? 0.5 : 1,
                    }}>
                    {delReqLoading ? 'Đang gửi...' : '📨 Gửi yêu cầu xóa dữ liệu'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <button className="btn-secondary" onClick={handleLogout} style={{ marginTop: 8 }}>🚪 Đăng xuất</button>
        <button onClick={handleDeleteAccount}
          style={{ background: 'none', border: '1px solid rgba(244,63,94,0.3)', borderRadius: 50, padding: 13, color: '#F43F5E', fontSize: 14, cursor: 'pointer', width: '100%' }}>
          🗑️ Xóa tài khoản
        </button>
        <p style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>Lama Stylers v{appVersion}</p>
      </div>

      {}
      {}
      {deleteModal && (
        <div style={stylesModal.overlay}>
          <div style={{ ...stylesModal.content, maxWidth: 340, padding: 24 }}>
            <p style={{ fontSize: 20, marginBottom: 4, textAlign: 'center' }}>🗑️</p>
            <h3 style={{ textAlign: 'center', fontSize: 16, marginBottom: 6 }}>Xóa tài khoản</h3>
            <p style={{ color: '#F43F5E', fontSize: 13, textAlign: 'center', marginBottom: 16, lineHeight: 1.5 }}>
              ⚠️ Toàn bộ dữ liệu sẽ bị xóa vĩnh viễn. Nhập mật khẩu để xác nhận.
            </p>
            <input
              className="input-field"
              type="password"
              placeholder="Mật khẩu hiện tại"
              value={deletePw}
              onChange={e => setDeletePw(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && !deleteLoading && confirmDeleteAccount()}
              style={{ marginBottom: 8 }}
            />
            {deleteError && <p style={{ color: '#F43F5E', fontSize: 12, marginBottom: 8 }}>{deleteError}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                className="btn-secondary"
                onClick={() => setDeleteModal(false)}
                style={{ flex: 1 }}
                disabled={deleteLoading}
              >
                Hủy
              </button>
              <button
                onClick={confirmDeleteAccount}
                disabled={deleteLoading}
                style={{ flex: 1, background: 'rgba(244,63,94,0.15)', border: '1px solid rgba(244,63,94,0.4)', borderRadius: 50, padding: 12, color: '#F43F5E', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}
              >
                {deleteLoading ? '...' : 'Xóa tài khoản'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPayment && selectedPkg && (
        <div style={stylesModal.overlay}>
          <div style={stylesModal.content}>
            <div style={stylesModal.header}>
              <h3>💳 Thanh toán</h3>
              <button onClick={handleCancelPayment} style={stylesModal.closeBtn}>✕</button>
            </div>
            {}
            <p style={{ textAlign: 'center', color: 'var(--bg-elevated)', fontSize: 11, margin: '4px 20px 0', paddingBottom: 4 }}>
              Kéo xuống để xem thêm hoặc hủy giao dịch
            </p>
            <MBQRPayment
              key={retryKey}
              amount={selectedPkg.price}
              userId={user.uid}
              userEmail={user.email}
              userName={profile?.name || user.displayName || ''}
              packageId={selectedPkg.id}
              packageName={selectedPkg.name}
              onSuccess={handlePaymentSuccess}
              onCancel={handleCancelPayment}
              onRetry={() => setRetryKey(k => k + 1)}
            />
          </div>
        </div>
      )}
    </div>
  )
}

const s = {
  sectionBtn: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', background: 'none', color: 'var(--text-primary)', fontSize: 15, fontWeight: 500, border: 'none', cursor: 'pointer', padding: 0 }
}

const stylesModal = {
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    zIndex: 1000, padding: 16
  },
  content: {
    background: 'var(--bg-primary)', borderRadius: 20, maxWidth: 480, width: '100%',

    maxHeight: '94vh', overflowY: 'auto', position: 'relative',
    WebkitOverflowScrolling: 'touch',
  },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '16px 20px 0'
  },
  closeBtn: {
    background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 18,
    cursor: 'pointer', padding: 4
  }
}
