import { useState, useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './hooks/useAuth.jsx'
import { OnlineStatusProvider } from './hooks/useOnlineStatus.jsx'
import ErrorBoundary from './components/ErrorBoundary'
import OfflineBanner from './components/OfflineBanner'
import PWAInstallPrompt from './components/PWAInstallPrompt'
import { ToastProvider } from './components/notifications/ToastNotification'
import Sparkles from './components/decor/Sparkles'
import AuthPage from './pages/AuthPage'
import { countUnreadNotifications, checkDailySuggestion } from './services/notificationService'
import { isOnboardingDone } from './services/onboardingStorage'
import './styles/global.css'

const BottomNav = lazy(() => import('./components/layout/BottomNav'))
const HaVyCompanion = lazy(() => import('./components/companion/HaVyCompanion'))
const Onboarding = lazy(() => import('./components/Onboarding'))
const FeedbackButton = lazy(() => import('./components/feedback/FeedbackButton'))
const CreditBadge = lazy(() => import('./components/CreditBadge'))
const HomePage = lazy(() => import('./pages/HomePage'))
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage'))
const TermsOfServicePage = lazy(() => import('./pages/TermsOfServicePage'))
const WardrobePage = lazy(() => import('./pages/WardrobePage'))
const OutfitsPage = lazy(() => import('./pages/OutfitsPage'))
const CommunityPage = lazy(() => import('./pages/CommunityPage'))
const FavoritesPage = lazy(() => import('./pages/FavoritesPage'))
const StyleAnalysisPage = lazy(() => import('./pages/StyleAnalysisPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))

// Ripple effect cho tất cả .btn-primary
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn-primary')
  if (!btn) return
  const r = document.createElement('span')
  r.className = 'ripple'
  const rect = btn.getBoundingClientRect()
  const size = Math.max(rect.width, rect.height)
  r.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX-rect.left-size/2}px;top:${e.clientY-rect.top-size/2}px`
  btn.appendChild(r)
  r.addEventListener('animationend', () => r.remove())
})

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
      <div style={{ fontSize: 40, color: 'var(--gold)', filter: 'drop-shadow(0 0 12px rgba(var(--gold-rgb),0.5))' }}>✦</div>
      <div className="spinner" />
    </div>
  )
  return user ? children : <Navigate to="/" replace />
}

function AppRoutes() {
  const { user } = useAuth()
  const [unreadCount, setUnreadCount] = useState(0)
  const [showOnboarding, setShowOnboarding] = useState(false)

  useEffect(() => {
    if (user && !isOnboardingDone(user.uid)) {
      setShowOnboarding(true)
    }
  }, [user])

  const uid = user?.uid
  useEffect(() => {
    if (!uid) return
    checkDailySuggestion(uid).catch(e =>
      console.warn('checkDailySuggestion failed:', e)
    )
    countUnreadNotifications(uid)
      .then(setUnreadCount)
      .catch(e => console.warn('countUnreadNotifications failed:', e))
    const t = setInterval(() =>
      countUnreadNotifications(uid)
        .then(setUnreadCount)
        .catch(e => console.warn('countUnreadNotifications interval failed:', e))
    , 120000)

    return () => { clearInterval(t) }
  }, [uid])

  return (
    <>
      {/* (v3.1.41) Sao trang trí toàn app, không theo mùa */}
      <Sparkles />
      <Suspense fallback={null}>
        {showOnboarding && (
          <Onboarding userId={user?.uid} onDone={() => setShowOnboarding(false)} />
        )}
      </Suspense>

      <main id="main-content" className="page-enter" style={user ? { paddingTop: 'calc(44px + env(safe-area-inset-top, 0px))' } : undefined}>
        <Suspense fallback={<div role="status" aria-live="polite" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>Đang tải…</div>}>
        <Routes>
          {}
          <Route path="/privacy-policy"    element={<PrivacyPolicyPage />} />
          <Route path="/terms-of-service"  element={<TermsOfServicePage />} />

          {}
          <Route path="/" element={user ? <Navigate to="/home" /> : <AuthPage />} />
          <Route path="/home"           element={<ProtectedRoute><HomePage /></ProtectedRoute>} />
          <Route path="/wardrobe"       element={<ProtectedRoute><WardrobePage /></ProtectedRoute>} />
          <Route path="/outfits"        element={<ProtectedRoute><OutfitsPage /></ProtectedRoute>} />
          <Route path="/community"      element={<ProtectedRoute><CommunityPage /></ProtectedRoute>} />
          <Route path="/favorites"      element={<ProtectedRoute><FavoritesPage /></ProtectedRoute>} />
          <Route path="/style-analysis" element={<ProtectedRoute><StyleAnalysisPage /></ProtectedRoute>} />
          <Route path="/settings"       element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
          <Route path="/notifications"  element={
            <ProtectedRoute>
              <NotificationsPage onUnreadChange={setUnreadCount} />
            </ProtectedRoute>
          } />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </main>
      <Suspense fallback={null}>
        {user && <BottomNav unreadCount={unreadCount} />}
        {user && (
          <aside aria-label="Credit và nhiệm vụ">
            <CreditBadge />
          </aside>
        )}
        {user && (
          <aside aria-label="Trợ lý Hạ Vy">
            <HaVyCompanion />
          </aside>
        )}
        {user && (
          <aside aria-label="Góp ý">
            <FeedbackButton />
          </aside>
        )}
        <PWAInstallPrompt />
      </Suspense>
      <ToastProvider />
    </>
  )
}

export default function App() {
  return (

    <ErrorBoundary>
      {}
      <OnlineStatusProvider>
        <OfflineBanner />
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </OnlineStatusProvider>
    </ErrorBoundary>
  )
}
