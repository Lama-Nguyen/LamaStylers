import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useOnlineStatus } from '../hooks/useOnlineStatus.jsx'

// Biến CSS dùng chung để các component nổi khác (vd. CreditBadge) có thể
// tự đẩy xuống khi banner này đang chiếm chỗ ở top, mà không cần Context —
// chỉ cần đọc `var(--offline-banner-height, 0px)` trong style của chúng.
const BANNER_HEIGHT_CSS_VAR = '--offline-banner-height'

export default function OfflineBanner() {
  const isOnline = useOnlineStatus()

  const [visible, setVisible] = useState(!isOnline)
  const [reconnecting, setReconnecting] = useState(false)
  const hideTimer = useRef(null)
  const bannerRef = useRef(null)

  useEffect(() => {
    if (!isOnline) {

      clearTimeout(hideTimer.current)
      setReconnecting(false)
      setVisible(true)
    } else {

      setReconnecting(true)
      hideTimer.current = setTimeout(() => {
        setVisible(false)
        setReconnecting(false)
      }, 1500)
    }
    return () => clearTimeout(hideTimer.current)
  }, [isOnline])

  // Đo chiều cao thật của banner (có thể xuống 2-3 dòng trên màn hình hẹp)
  // và publish ra CSS variable ở :root, để CreditBadge tự đẩy xuống theo.
  // Cập nhật lại khi resize (xoay màn hình / đổi kích thước) vì số dòng có
  // thể thay đổi.
  useLayoutEffect(() => {
    const root = document.documentElement

    if (!visible || !bannerRef.current) {
      root.style.setProperty(BANNER_HEIGHT_CSS_VAR, '0px')
      return
    }

    const updateHeight = () => {
      if (bannerRef.current) {
        root.style.setProperty(BANNER_HEIGHT_CSS_VAR, `${bannerRef.current.offsetHeight}px`)
      }
    }

    updateHeight()
    window.addEventListener('resize', updateHeight)
    return () => window.removeEventListener('resize', updateHeight)
  }, [visible, reconnecting])

  // Đảm bảo dọn biến CSS khi banner unmount hẳn (vd. hot reload / route thay đổi lớn)
  useEffect(() => {
    return () => document.documentElement.style.setProperty(BANNER_HEIGHT_CSS_VAR, '0px')
  }, [])

  if (!visible) return null

  return (
    <div
      ref={bannerRef}
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9999,
        background: reconnecting ? '#10B981' : 'var(--gold)',
        color: 'var(--bg-primary)',
        padding: '8px 16px',
        textAlign: 'center',
        fontSize: 13,
        fontWeight: 600,
        transition: 'background 0.3s ease',

        paddingTop: 'calc(8px + env(safe-area-inset-top, 0px))',
      }}
    >
      {reconnecting
        ? '✅ Đã kết nối lại — đang đồng bộ dữ liệu...'
        : '📡 Mất kết nối mạng — bạn vẫn xem được dữ liệu đã tải, nhưng không thể thêm đồ mới, tạo outfit hoặc nhắn Hạ Vy lúc này.'}
    </div>
  )
}
