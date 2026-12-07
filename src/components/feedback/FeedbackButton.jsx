import { useState, useRef } from 'react'
import { useAuth } from '../../hooks/useAuth.jsx'
import { callApi } from '../../services/callApi'
import { trackFeedbackSent } from '../../services/analyticsService'

const FEEDBACK_TYPES = ['🐛 Bug', '💡 Góp ý', '❤️ Khen ngợi', '❓ Khác']

export default function FeedbackButton() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [type, setType] = useState(FEEDBACK_TYPES[0])
  const [content, setContent] = useState('')
  const [email, setEmail] = useState(user?.email || '')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const textareaRef = useRef(null)

  const handleOpen = () => {
    setOpen(true)
    setSent(false)
    setError('')
    setTimeout(() => textareaRef.current?.focus(), 100)
  }

  const handleClose = () => {
    setOpen(false)
    setContent('')
    setType(FEEDBACK_TYPES[0])
    setError('')
  }

  const handleSend = async () => {
    if (!content.trim()) {
      setError('Vui lòng nhập nội dung feedback')
      return
    }
    if (content.trim().length < 5) {
      setError('Feedback quá ngắn (ít nhất 5 ký tự)')
      return
    }

    setSending(true)
    setError('')

    try {
      const result = await callApi('sendFeedback', {
        type,
        content: content.trim(),
        email: email.trim() || user?.email || 'Ẩn danh',
        userId: user?.uid || 'anonymous',
        platform: 'web',
        userAgent: navigator.userAgent,
        url: window.location.pathname,
      }, { retry: false })

      // Server đã xác nhận lưu DB hoặc Telegram gửi thành công.
      if (result?.success === true && (result.persisted === true || result.telegram === true)) {
        setSent(true)
        setContent('')
        trackFeedbackSent()
        setTimeout(handleClose, 2500)
      } else {
        setError('Máy chủ chưa xác nhận lưu feedback. Vui lòng thử lại.')
      }
    } catch (err) {
      console.error('Lưu feedback thất bại:', err)
      setError('Không thể gửi feedback lúc này. Vui lòng thử lại.')
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      {/* Nút nổi — đặt bên trái để không đè lên bong bóng chat Hạ Vy (bên phải, cùng độ cao) */}
      <button
        onClick={handleOpen}
        title="Gửi feedback / báo lỗi"
        aria-label="Gửi feedback"
        style={s.fab}
      >
        🐞
      </button>

      {open && (
        <div
          style={s.overlay}
          onClick={e => e.target === e.currentTarget && handleClose()}
        >
          <div style={s.modal}>
            <div style={s.header}>
              <h3 style={s.headerTitle}>Gửi Feedback</h3>
              <button onClick={handleClose} style={s.closeX} aria-label="Đóng">✕</button>
            </div>

            <div style={s.body}>
              {sent ? (
                <div style={{ textAlign: 'center', padding: '24px 0' }}>
                  <div style={{ fontSize: 36, marginBottom: 12 }}>🎉</div>
                  <p style={{ color: 'var(--text-primary)', fontWeight: 600, margin: 0 }}>Đã gửi feedback!</p>
                  <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 4 }}>Cảm ơn bạn đã góp ý cho Lama Stylers</p>
                </div>
              ) : (
                <>
                  <div style={s.field}>
                    <label style={s.label}>Loại feedback</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {FEEDBACK_TYPES.map(t => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setType(t)}
                          style={type === t ? s.chipActive : s.chip}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={s.field}>
                    <label style={s.label}>
                      Nội dung <span style={{ color: '#F43F5E' }}>*</span>
                    </label>
                    <textarea
                      ref={textareaRef}
                      value={content}
                      onChange={e => { setContent(e.target.value); setError('') }}
                      placeholder={
                        type.includes('Bug')
                          ? 'Mô tả lỗi bạn gặp phải, các bước tái hiện...'
                          : type.includes('Góp ý')
                          ? 'Tính năng bạn muốn thấy, cải tiến bạn đề xuất...'
                          : 'Nhập nội dung...'
                      }
                      rows={4}
                      maxLength={1000}
                      style={s.textarea}
                    />
                    <div style={{ textAlign: 'right', fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                      {content.length}/1000
                    </div>
                  </div>

                  <div style={s.field}>
                    <label style={s.label}>
                      Email phản hồi <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(tuỳ chọn)</span>
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="email@example.com"
                      style={s.input}
                    />
                  </div>

                  {error && <p style={s.errorText}>{error}</p>}

                  <div style={{ display: 'flex', gap: 12, paddingTop: 4 }}>
                    <button type="button" onClick={handleClose} style={s.btnSecondary}>
                      Huỷ
                    </button>
                    <button
                      type="button"
                      onClick={handleSend}
                      disabled={sending || !content.trim()}
                      style={{ ...s.btnPrimary, opacity: (sending || !content.trim()) ? 0.5 : 1, cursor: (sending || !content.trim()) ? 'not-allowed' : 'pointer' }}
                    >
                      {sending ? 'Đang gửi...' : 'Gửi feedback'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const s = {
  fab: {
    position: 'fixed', bottom: 80, left: 16, zIndex: 40,
    width: 40, height: 40, borderRadius: '50%',
    background: 'rgba(26,18,48,0.9)', border: '1px solid rgba(var(--accent-rgb),0.3)',
    fontSize: 17, display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 4px 14px rgba(0,0,0,0.4)', cursor: 'pointer',
  },
  overlay: {
    position: 'fixed', inset: 0, zIndex: 150,
    display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 16,
    background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
  },
  modal: {
    position: 'relative', width: '100%', maxWidth: 420,
    background: 'var(--bg-primary)', border: '1px solid rgba(var(--accent-rgb),0.25)',
    borderRadius: 16, boxShadow: '0 20px 60px rgba(0,0,0,0.5)', overflow: 'hidden',
  },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '16px 20px', borderBottom: '1px solid rgba(var(--accent-rgb),0.15)',
  },
  headerTitle: { fontWeight: 600, color: 'var(--text-primary)', fontSize: 15, margin: 0 },
  closeX: { background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 18, lineHeight: 1, cursor: 'pointer' },
  body: { padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 },
  field: { display: 'flex', flexDirection: 'column' },
  label: { fontSize: 13, color: 'var(--text-muted)', fontWeight: 500, marginBottom: 8 },
  chip: {
    padding: '6px 12px', borderRadius: 50, fontSize: 13, cursor: 'pointer',
    background: 'var(--bg-elevated)', border: '1px solid rgba(var(--accent-rgb),0.2)', color: 'var(--text-muted)',
  },
  chipActive: {
    padding: '6px 12px', borderRadius: 50, fontSize: 13, cursor: 'pointer',
    background: 'var(--btn-primary)', border: '1px solid var(--btn-primary)', color: '#fff',
  },
  textarea: {
    width: '100%', background: 'var(--bg-elevated)', border: '1px solid rgba(var(--accent-rgb),0.25)',
    borderRadius: 10, padding: '10px 12px', color: 'var(--text-primary)', fontSize: 14,
    resize: 'none', outline: 'none', fontFamily: 'inherit',
  },
  input: {
    width: '100%', background: 'var(--bg-elevated)', border: '1px solid rgba(var(--accent-rgb),0.25)',
    borderRadius: 10, padding: '10px 12px', color: 'var(--text-primary)', fontSize: 14, outline: 'none',
  },
  errorText: { color: '#F43F5E', fontSize: 13, background: 'rgba(244,63,94,0.1)', padding: '8px 12px', borderRadius: 8, margin: 0 },
  btnSecondary: {
    flex: 1, padding: '10px', borderRadius: 10, background: 'var(--bg-elevated)', border: 'none',
    color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer',
  },
  btnPrimary: {
    flex: 1, padding: '10px', borderRadius: 10, background: 'var(--btn-primary)', border: 'none',
    color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer',
  },
}
