import { useState, useEffect, useCallback } from 'react'
import { fetchMissions, claimMission } from '../services/creditService'
import { toVietnameseErrorMessage } from '../services/errorMessages'
import { showToast } from './notifications/ToastNotification'

// Bảng nhiệm vụ mở từ ô credit. Credit chỉ được cộng khi user bấm "Nhận".
export default function MissionsPanel({ onClose, onUpgrade, onClaimableChange }) {
  const [missions, setMissions] = useState(null)
  const [error, setError]       = useState('')
  const [busyId, setBusyId]     = useState(null)

  const load = useCallback(async () => {
    try {
      const res = await fetchMissions()
      // (v3.1.33) Nhiệm vụ đã nhận credit thì biến mất khỏi danh sách
      // (tránh tồn đọng) — nhiệm vụ lặp lại theo ngày/tuần sẽ hiện lại
      // khi đủ điều kiện nhận lần sau.
      const visible = (res.missions || []).filter(m => m.status !== 'claimed')
      setMissions(visible)
      setError('')
      if (onClaimableChange) onClaimableChange((res.missions || []).filter(m => m.status === 'claimable').length)
    } catch (e) {
      setError(toVietnameseErrorMessage(e, 'Không tải được nhiệm vụ. Vui lòng thử lại.'))
    }
  }, [onClaimableChange])

  useEffect(() => { load() }, [load])

  const handleClaim = async (m) => {
    if (busyId) return
    setBusyId(m.id)
    try {
      const res = await claimMission(m.id)
      if (res?.granted) {
        showToast.success(`⚡ +${res.amount} credit — ${m.title}`, 3500)
      } else if (res?.reason === 'not_completed') {
        showToast.error('Bạn chưa hoàn thành nhiệm vụ này.')
      } else if (res?.reason === 'already_claimed') {
        showToast.info('Nhiệm vụ này đã nhận rồi.')
      }
      await load()
    } catch (e) {
      showToast.error(toVietnameseErrorMessage(e, 'Không nhận được credit. Vui lòng thử lại.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div role="dialog" aria-label="Nhiệm vụ nhận credit" style={st.panel}>
      <div style={st.header}>
        <strong style={{ color: 'var(--accent-light)', fontSize: 14 }}>⚡ Nhiệm vụ nhận credit</strong>
        <button type="button" onClick={onClose} aria-label="Đóng" style={st.close}>×</button>
      </div>

      {error && <p role="alert" style={{ color: '#FCA5A5', fontSize: 12, margin: '8px 0' }}>{error}</p>}
      {!missions && !error && <p style={st.muted}>Đang tải…</p>}

      {missions && missions.length === 0 && (
        <p style={{ ...st.muted, textAlign: 'center', padding: '12px 0 4px' }}>
          🎉 Đã nhận hết nhiệm vụ hôm nay — quay lại ngày mai nhé!
        </p>
      )}

      {missions && missions.length > 0 && (
        <ul style={st.list}>
          {missions.map(m => {
            const pct = Math.round((Math.min(m.current, m.target) / m.target) * 100)
            return (
              <li key={m.id} style={st.item}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: 'var(--accent-light)', fontSize: 13, fontWeight: 600 }}>
                    {m.title} <span style={{ color: '#A7F3D0', fontWeight: 700 }}>+{m.reward}</span>
                    {typeof m.streak === 'number' && m.streak > 0 && (
                      <span style={{ color: '#FBBF24', fontWeight: 700, marginLeft: 6 }}>🔥 {m.streak} ngày</span>
                    )}
                  </div>
                  <div style={st.muted}>{m.description}</div>
                  {m.target > 1 && m.status !== 'claimed' && (
                    <div aria-label={`Tiến độ ${m.current}/${m.target}`} style={st.bar}>
                      <div style={{ ...st.barFill, width: `${pct}%` }} />
                    </div>
                  )}
                  {m.target > 1 && m.status !== 'claimed' && (
                    <div style={{ ...st.muted, marginTop: 2 }}>{m.current}/{m.target}</div>
                  )}
                </div>
                {m.status === 'claimable' && (
                  <button type="button" onClick={() => handleClaim(m)} disabled={busyId === m.id} style={st.claim}>
                    {busyId === m.id ? '…' : 'Nhận'}
                  </button>
                )}
                {m.status === 'locked' && <span style={st.tag}>Chưa xong</span>}
                {m.status === 'claimed' && <span style={{ ...st.tag, color: '#A7F3D0' }}>✓ Đã nhận</span>}
              </li>
            )
          })}
        </ul>
      )}

      {onUpgrade && (
        <button type="button" onClick={onUpgrade} style={st.upgrade}>👑 Nâng cấp Premium</button>
      )}
    </div>
  )
}

const st = {
  panel: {
    position: 'absolute', right: 0, top: '110%', marginTop: 4, width: 300, maxWidth: '86vw',
    background: 'var(--bg-elevated)', border: '1px solid rgba(var(--accent-rgb),0.35)', borderRadius: 14,
    padding: 12, zIndex: 100, boxShadow: '0 8px 28px rgba(0,0,0,0.55)', pointerEvents: 'auto',
  },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  close: { background: 'none', border: 'none', color: 'var(--accent-light)', cursor: 'pointer', fontSize: 20, lineHeight: 1 },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '60vh', overflowY: 'auto' },
  item: { display: 'flex', alignItems: 'center', gap: 10, padding: 10, background: 'var(--bg-elevated)', borderRadius: 10 },
  muted: { color: 'var(--text-secondary)', fontSize: 11, lineHeight: 1.4, margin: 0 },
  bar: { height: 5, background: 'rgba(var(--accent-rgb),0.25)', borderRadius: 999, marginTop: 6, overflow: 'hidden' },
  barFill: { height: '100%', background: 'var(--accent-light)', borderRadius: 999, transition: 'width 0.3s ease' },
  claim: { padding: '7px 14px', background: 'var(--btn-primary-dark)', color: '#fff', border: 'none', borderRadius: 999, fontWeight: 700, fontSize: 12, cursor: 'pointer' },
  tag: { color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap' },
  upgrade: { marginTop: 10, width: '100%', padding: '8px 0', background: 'linear-gradient(135deg,var(--btn-primary),var(--btn-primary-dark))', border: 'none', borderRadius: 8, color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
}
