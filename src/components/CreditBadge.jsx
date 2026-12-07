import { useState, useEffect, useRef } from 'react'
import { useNavigate }                  from 'react-router-dom'
import { useAuth }                      from '../hooks/useAuth.jsx'
import MissionsPanel                    from './MissionsPanel'
import { fetchMissions }                from '../services/creditService'
import { isPremiumPurchaseEnabled }     from '../lib/premiumVisibility'

const LOW_CREDIT_WARNED_KEY = 'lama_low_credit_warned'

export default function CreditBadge() {
  const { user, profile, isPremium } = useAuth()
  const navigate               = useNavigate()
  const credits = profile?.credits ?? 0

  const prevCreditsRef  = useRef(credits)
  const [delta, setDelta]     = useState(null)
  const [shake, setShake]     = useState(false)
  const [pulse, setPulse]     = useState(false)
  const [showTooltip, setShowTooltip] = useState(false)
  const [claimable, setClaimable] = useState(0)

  // Chấm đỏ "có nhiệm vụ nhận được" — chỉ báo, KHÔNG tự cộng credit.
  useEffect(() => {
    if (!user?.uid) return undefined
    let alive = true
    const refresh = () => {
      fetchMissions()
        .then(r => { if (alive) setClaimable((r.missions || []).filter(m => m.status === 'claimable').length) })
        .catch(() => {})
    }
    refresh()
    window.addEventListener('lama:missionsChanged', refresh)
    return () => { alive = false; window.removeEventListener('lama:missionsChanged', refresh) }
  }, [user?.uid])

  useEffect(() => {
    const prev = prevCreditsRef.current
    if (prev === credits) return
    prevCreditsRef.current = credits

    const diff = credits - prev
    if (diff !== 0) {
      setDelta(diff > 0 ? `+${diff}` : `${diff}`)
      setPulse(true)
      const t = setTimeout(() => { setDelta(null); setPulse(false) }, 1800)
      return () => clearTimeout(t)
    }
  }, [credits])

  useEffect(() => {
    if (isPremium) return
    if (credits < 3 && credits >= 0) {
      setShake(true)
      const t = setTimeout(() => setShake(false), 600)

      if (!sessionStorage.getItem(LOW_CREDIT_WARNED_KEY)) {
        sessionStorage.setItem(LOW_CREDIT_WARNED_KEY, '1')

        setTimeout(() => {

          window.dispatchEvent(new CustomEvent('lama:lowCredit', { detail: { credits } }))
        }, 1000)
      }

      return () => clearTimeout(t)
    }
  }, [credits, isPremium])

  if (isPremium) {
    return (
      <div style={badgeContainerStyle}>
        {showTooltip && (
          <MissionsPanel onClose={() => setShowTooltip(false)} onClaimableChange={setClaimable} />
        )}
        <button
          type="button"
          onClick={() => setShowTooltip(v => !v)}
          aria-expanded={showTooltip}
          style={{ ...badgeStyle, border: 'none', background: 'linear-gradient(135deg, var(--btn-primary), var(--btn-primary-dark))', color: '#fff', cursor: 'pointer', pointerEvents: 'auto' }}
          title="Premium đang bật; credits là số dư quà tặng riêng. Bấm để xem nhiệm vụ."
        >
          ✦ Premium <span style={{ opacity: 0.85 }}>·</span> ⚡ {credits.toLocaleString('vi-VN')}
          {claimable > 0 && <span aria-label={`${claimable} nhiệm vụ có thể nhận`} style={dotStyle} />}
        </button>
      </div>
    )
  }

  const isLow   = credits < 3
  const isMid   = credits >= 3 && credits < 10
  const color   = isLow ? '#EF4444' : isMid ? 'var(--gold)' : '#10B981'
  const bg      = isLow ? 'rgba(239,68,68,0.12)' : isMid ? 'rgba(var(--gold-rgb),0.12)' : 'rgba(16,185,129,0.12)'

  return (
    <div style={badgeContainerStyle}>
      {}
      {showTooltip && (
        <MissionsPanel
          onClose={() => setShowTooltip(false)}
          onUpgrade={isPremiumPurchaseEnabled() ? () => { setShowTooltip(false); navigate('/settings') } : undefined}
          onClaimableChange={setClaimable}
        />
      )}

      <div
        onClick={() => setShowTooltip(v => !v)}
        style={{
          ...badgeStyle,
          background: bg,
          border: `1px solid ${color}40`,
          color,
          animation: shake ? 'creditShake 0.5s ease' : pulse ? 'creditPulse 0.3s ease' : undefined,
          cursor: 'pointer',
          pointerEvents: 'auto',
        }}
        title={isLow ? 'Sắp hết credit — bấm để xem nhiệm vụ kiếm thêm' : 'Credit còn lại — bấm để xem nhiệm vụ'}
        role="button"
        tabIndex={0}
        aria-expanded={showTooltip}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowTooltip(v => !v) } }}
      >
        <span style={{ fontSize: 12 }}>⚡</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, fontSize: 13 }}>
          {credits}
        </span>
        {claimable > 0 && <span aria-label={`${claimable} nhiệm vụ có thể nhận`} style={dotStyle} />}
        {isLow && (
          <span style={{ fontSize: 10, fontWeight: 600, color: '#EF4444', marginLeft: 2 }}>
            sắp hết
          </span>
        )}

        {}
        {delta && (
          <span style={{
            position: 'absolute', top: -18, right: 0,
            fontSize: 12, fontWeight: 700,
            color: delta.startsWith('+') ? '#10B981' : '#EF4444',
            animation: 'creditDelta 1.6s ease forwards',
            whiteSpace: 'nowrap', pointerEvents: 'none',
          }}>
            {delta}
          </span>
        )}
      </div>

      <style>{`
        @keyframes creditShake {
          0%,100% { transform: translateX(0); }
          20%      { transform: translateX(-4px); }
          40%      { transform: translateX(4px); }
          60%      { transform: translateX(-3px); }
          80%      { transform: translateX(3px); }
        }
        @keyframes creditPulse {
          0%   { transform: scale(1); }
          50%  { transform: scale(1.18); }
          100% { transform: scale(1); }
        }
        @keyframes creditDelta {
          0%   { opacity: 1; transform: translateY(0); }
          70%  { opacity: 1; transform: translateY(-14px); }
          100% { opacity: 0; transform: translateY(-20px); }
        }
      `}</style>
    </div>
  )
}

const badgeContainerStyle = {
  position: 'fixed',
  // Khi OfflineBanner đang hiện (top:0, có thể xuống 2-3 dòng), banner tự
  // publish chiều cao thật của nó vào biến CSS này (xem OfflineBanner.jsx).
  // Mặc định 0px khi không có banner → giữ nguyên vị trí top:12 như cũ.
  top: 'calc(12px + var(--offline-banner-height, 0px))',
  right: 14, zIndex: 50,
  transition: 'top 0.25s ease',
}
const badgeStyle = {
  position: 'relative', display: 'inline-flex', alignItems: 'center',
  gap: 5, borderRadius: 20, padding: '5px 10px',
  backdropFilter: 'blur(8px)', boxShadow: '0 2px 12px rgba(0,0,0,0.3)',
  transition: 'color 0.4s, background 0.4s', userSelect: 'none',
}
const dotStyle = {
  position: 'absolute', top: -3, right: -3, width: 10, height: 10,
  borderRadius: '50%', background: '#EF4444', border: '2px solid var(--bg-primary)',
}
