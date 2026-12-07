import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { login, register, loginWithGoogle, resetPassword, getAuthErrorMessage } from '../services/authService'
import { useAuth } from '../hooks/useAuth.jsx'

const injectAuthStyles = () => {
  if (document.getElementById('auth-page-styles')) return
  const el = document.createElement('style')
  el.id = 'auth-page-styles'
  el.textContent = `
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes fadeSlideUp {
      from { opacity: 0; transform: translateY(8px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    .auth-input:focus { outline: none; border-color: var(--gold) !important; box-shadow: 0 0 0 2px rgba(var(--gold-rgb),0.25); }
    .hint-chip:hover { background: rgba(var(--gold-rgb),0.22) !important; transform: translateY(-1px); }
  `
  document.head.appendChild(el)
}
injectAuthStyles()

const COMPANION_HINTS = [
  { icon: '👗', text: 'Gợi ý outfit cho ngày mai' },

  { icon: '💬', text: 'Hỏi Hạ Vy dựa trên tủ đồ thật của bạn' },
  { icon: '💼', text: 'Mix & match đồ đi làm' },
  { icon: '🎉', text: 'Outfit cho buổi tiệc cuối tuần' },
  { icon: '📦', text: 'Tủ đồ còn thiếu gì?' },
  { icon: '🎨', text: 'Phân tích phong cách của tôi' },
]

const SplashScreen = () => (
  <div style={styles.splash}>
    {}
    <img src="/icon-110.webp" alt="" style={styles.splashLogo} />
    <div style={styles.splashSpinner} />
    <p style={styles.splashText}>Đang khởi động...</p>
  </div>
)

export default function AuthPage() {
  const { user, loading: authLoading } = useAuth()
  const navigate = useNavigate()

  const [mode, setMode]           = useState('login')
  const [form, setForm]           = useState({ name: '', email: '', password: '' })
  const [error, setError]         = useState('')
  const [info, setInfo]           = useState('')
  const [loading, setLoading]     = useState(false)
  const [rememberMe, setRemember]   = useState(true)
  const [showPass, setShowPass]     = useState(false)
  const [agreedToTerms, setAgreed]  = useState(false)

  useEffect(() => {
    let active = true
    if (!authLoading && user && active) navigate('/home', { replace: true })
    return () => { active = false }
  }, [user, authLoading, navigate])

  if (authLoading) return <SplashScreen />

  const handleChange = e => {
    setError('')
    setInfo('')
    setForm(f => ({ ...f, [e.target.name]: e.target.value }))
  }

  const handleSubmit = async () => {

    if (loading) return
    setError('')
    if (mode === 'register' && !form.name.trim()) return setError('Vui lòng nhập tên của bạn')
    if (mode === 'register' && !agreedToTerms) return setError('Vui lòng đọc và đồng ý với điều khoản dịch vụ')
    if (!form.email || !form.password) return setError('Vui lòng điền đầy đủ thông tin')
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())
    if (!emailOk) return setError('Email không hợp lệ')
    if (form.password.length < 6) return setError('Mật khẩu cần ít nhất 6 ký tự')
    setLoading(true)
    try {
      if (mode === 'login') {
        await login(form.email, form.password)
        navigate('/home', { replace: true })
      } else {
        const newUser = await register(form.email, form.password, form.name)
        if (!newUser) {
          setInfo('Đã gửi email xác minh. Kiểm tra hộp thư (cả mục Spam) rồi bấm link để kích hoạt tài khoản.')
          return
        }
        navigate('/home', { replace: true })
      }
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Đã có lỗi xảy ra. Thử lại sau.'))
    } finally { setLoading(false) }
  }

  const handleForgot = async () => {
    if (loading) return
    setError(''); setInfo('')
    const email = form.email.trim()
    if (!email) return setError('Nhập email của bạn ở ô phía trên, rồi bấm "Quên mật khẩu?"')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Email không hợp lệ')
    setLoading(true)
    try {
      await resetPassword(email)
      setInfo('Nếu email này đã đăng ký, bạn sẽ nhận được thư đặt lại mật khẩu trong ít phút (nhớ kiểm tra cả mục Spam).')
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Không gửi được email. Thử lại sau.'))
    } finally { setLoading(false) }
  }

  const handleGoogle = async () => {
    if (loading) return
    setError('')
    setLoading(true)
    try {
      // Supabase Google login dùng redirect: trình duyệt sẽ rời trang
      // sang Google, không navigate ngay ở đây (sẽ hủy redirect).
      await loginWithGoogle()
    } catch (e) {
      setError(getAuthErrorMessage(e, 'Đăng nhập Google thất bại'))
      setLoading(false)
    }
  }

  return (
    <div style={styles.page}>

      {}
      <div style={styles.logoArea}>
        <div style={styles.logoIconWrap}>
          <img src="/icon-110.webp" alt="" style={styles.logoImage} />
        </div>
        <h1 style={styles.logoText}>Lama Stylers</h1>
        <p style={styles.tagline}>Tủ đồ thông minh của bạn</p>
      </div>

      {}
      {mode === 'login' && (
        <div style={styles.hintsSection}>
          <p style={styles.hintsLabel}>✨ Hạ Vy có thể giúp bạn:</p>
          <div style={styles.hintsGrid}>
            {COMPANION_HINTS.map((h, i) => (
              <div
                key={i}
                className="hint-chip"
                style={{
                  ...styles.hintChip,
                  animation: `fadeSlideUp 0.3s ease ${i * 0.05}s both`,
                }}
              >
                <span style={styles.hintIcon}>{h.icon}</span>
                <span style={styles.hintText}>{h.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {}
      <div style={styles.tabs}>
        {['login', 'register'].map(m => (
          <button key={m} type="button"
            style={{ ...styles.tab, ...(mode === m ? styles.tabActive : {}) }}
            onClick={() => {
              setMode(m); setError(''); setInfo('')
              setShowPass(false)
              setForm({ name: '', email: '', password: '' })
            }}>
            {m === 'login' ? 'Đăng nhập' : 'Đăng ký'}
          </button>
        ))}
      </div>

      {}
      <div style={styles.form}>
        {mode === 'register' && (
          <div style={styles.field}>
            <label htmlFor="auth-name" style={styles.label}>Họ và tên</label>
            <input id="auth-name" className="input-field" name="name" placeholder="Nguyễn Văn A"
              value={form.name} onChange={handleChange}
              onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
          </div>
        )}
        <div style={styles.field}>
          <label htmlFor="auth-email" style={styles.label}>Email</label>
          <input id="auth-email" className="input-field" name="email" type="email"
            placeholder="email@example.com"
            value={form.email} onChange={handleChange}
            onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
        </div>
        <div style={styles.field}>
          <label htmlFor="auth-password" style={styles.label}>Mật khẩu</label>
          <div style={styles.passWrap}>
            <input
              className="input-field"
              id="auth-password"
              name="password"
              type={showPass ? 'text' : 'password'}
              placeholder="••••••••"
              value={form.password}
              onChange={handleChange}
              onKeyDown={e => e.key === 'Enter' && handleSubmit()}
              style={{ flex: 1, minWidth: 0, minHeight: 48, height: 48, paddingRight: 48 }}
            />
            <button type="button" style={styles.eyeBtn}
              onClick={() => setShowPass(v => !v)}
              aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
              {showPass ? '🙈' : '👁️'}
            </button>
          </div>
        </div>

        {mode === 'login' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <label style={styles.rememberRow}>
              <input type="checkbox" checked={rememberMe}
                onChange={e => setRemember(e.target.checked)}
                style={styles.checkbox} />
              <span style={styles.rememberLabel}>Ghi nhớ đăng nhập</span>
            </label>
            <button type="button" onClick={handleForgot} disabled={loading}
              style={{ background: 'none', border: 'none', color: 'var(--gold)', fontSize: 13, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
              Quên mật khẩu?
            </button>
          </div>
        )}

        {}
        {mode === 'register' && (
          <label style={{ ...styles.rememberRow, alignItems: 'flex-start', marginTop: 10 }}>
            <input
              type="checkbox"
              checked={agreedToTerms}
              onChange={e => { setAgreed(e.target.checked); setError('') }}
              style={{ ...styles.checkbox, marginTop: 3, flexShrink: 0 }}
            />
            <span style={{ ...styles.rememberLabel, lineHeight: 1.5 }}>
              Tôi đã đọc và đồng ý với{' '}
              <a href="/terms-of-service" target="_blank" rel="noopener noreferrer"
                style={{ color: 'var(--gold)', textDecoration: 'underline' }}>
                Điều khoản dịch vụ
              </a>
              {' '}và{' '}
              <a href="/privacy-policy" target="_blank" rel="noopener noreferrer"
                style={{ color: 'var(--gold)', textDecoration: 'underline' }}>
                Chính sách bảo mật
              </a>
              {' '}của Lama Stylers.
            </span>
          </label>
        )}

        {error && <p role="alert" aria-live="polite" style={styles.errorText}>{error}</p>}
        {info && <p style={{ color: '#10B981', fontSize: 13, margin: 0 }}>{info}</p>}

        <button type="button" className="btn-primary" onClick={handleSubmit}
          disabled={loading || (mode === 'register' && !agreedToTerms)}
          style={{ marginTop: 8, opacity: (mode === 'register' && !agreedToTerms) ? 0.5 : 1 }}>
          {loading ? 'Đang xử lý...' : mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
        </button>
      </div>

      {}
      <div style={styles.divider}>
        <div style={styles.dividerLine} />
        <span style={styles.dividerText}>hoặc</span>
        <div style={styles.dividerLine} />
      </div>

      {}
      <button type="button" onClick={handleGoogle} disabled={loading}
        style={{ ...styles.googleBtn, ...(loading ? styles.btnDisabled : {}) }}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
        </svg>
        Đăng nhập với Google
      </button>

    </div>
  )
}

const styles = {

  splash: {
    minHeight: '100vh', display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 16,
    background: 'var(--bg-primary)',
  },

  splashLogo: { width: 88, height: 88, borderRadius: 28, objectFit: 'cover' },
  splashSpinner: {
    width: 36, height: 36, borderRadius: '50%',
    border: '3px solid rgba(var(--accent-rgb),0.2)',
    borderTop: '3px solid var(--gold)',
    animation: 'spin 0.9s linear infinite',
  },
  splashText: { color: 'var(--text-muted)', fontSize: 14 },

  page: {
    minHeight: '100vh', display: 'flex', flexDirection: 'column',
    justifyContent: 'center', padding: '32px 24px',
    maxWidth: 420, margin: '0 auto',
  },
  logoArea: { textAlign: 'center', marginBottom: 28 },

  logoIconWrap: {
    display: 'inline-block', borderRadius: 28, marginBottom: 12,
    boxShadow: '0 0 32px rgba(var(--gold-rgb),0.4), 0 0 0 1px rgba(var(--gold-rgb),0.2)',
  },
  logoImage: {
    width: 88, height: 88, borderRadius: 28,
    objectFit: 'cover', display: 'block',
  },
  logoText: {
    fontSize: 36, fontFamily: 'Playfair Display, serif',
    background: 'linear-gradient(135deg, var(--gold), #E85D75)',
    WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
  },
  tagline: { color: 'var(--text-muted)', fontSize: 14, marginTop: 6 },

  hintsSection: { marginBottom: 24 },
  hintsLabel: {
    color: 'var(--text-muted)', fontSize: 12, fontWeight: 500,
    marginBottom: 10, textAlign: 'center',
  },
  hintsGrid: {
    display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8,
  },
  hintChip: {
    display: 'flex', alignItems: 'center', gap: 8,
    background: 'rgba(var(--gold-rgb),0.1)',
    border: '1px solid rgba(var(--gold-rgb),0.25)',
    borderRadius: 12, padding: '8px 10px',
    cursor: 'default', transition: 'all 0.2s',
  },
  hintIcon: { fontSize: 16, flexShrink: 0 },
  hintText: { color: 'var(--gold-light)', fontSize: 11, lineHeight: 1.3 },

  tabs: {
    display: 'flex', background: 'var(--bg-primary)',
    borderRadius: 12, padding: 4, marginBottom: 20,
  },
  tab: {
    flex: 1, padding: '10px', borderRadius: 10, background: 'none',
    color: 'var(--text-muted)', fontWeight: 500, fontSize: 14, transition: 'all 0.2s',
    border: 'none', cursor: 'pointer',
  },
  tabActive: {
    background: 'linear-gradient(135deg, var(--gold-light), var(--gold-deep))',
    color: 'var(--bg-primary)', boxShadow: '0 2px 12px rgba(var(--gold-rgb),0.35)',
  },

  form: { display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 20 },
  field: { display: 'flex', flexDirection: 'column', gap: 6 },
  label: { color: 'var(--text-muted)', fontSize: 13, fontWeight: 500 },
  passWrap: { position: 'relative', display: 'flex', alignItems: 'center' },
  eyeBtn: {
    position: 'absolute', right: 4, width: 44, height: 44,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'none', border: 'none', cursor: 'pointer',
    fontSize: 16, padding: 0, lineHeight: 1,
  },
  errorText: { color: '#F43F5E', fontSize: 13, margin: 0 },

  rememberRow: { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' },
  checkbox: { accentColor: 'var(--gold)', width: 16, height: 16, cursor: 'pointer' },
  rememberLabel: { color: 'var(--text-muted)', fontSize: 13 },

  divider: { display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0' },
  dividerLine: { flex: 1, height: 1, background: 'rgba(var(--gold-rgb),0.25)' },
  dividerText: { color: 'var(--text-muted)', fontSize: 13, whiteSpace: 'nowrap' },

  btnDisabled: { opacity: 0.5, cursor: 'not-allowed', pointerEvents: 'none' },

  googleBtn: {
    width: '100%', padding: '14px',
    background: 'var(--bg-primary)', border: '1px solid rgba(var(--gold-rgb),0.25)',
    borderRadius: 50, color: 'var(--text-primary)', fontSize: 15, fontWeight: 500,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    gap: 10, marginTop: 8, cursor: 'pointer', transition: 'all 0.2s',
  },
}
