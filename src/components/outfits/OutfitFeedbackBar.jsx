import { useState, useEffect } from 'react'
import { submitOutfitFeedback, getOutfitFeedback } from '../../services/outfitService'
import { showToast } from '../notifications/ToastNotification'

const s = {
  row: { display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' },
  btn: (active, color) => ({
    display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 10,
    border: `1px solid ${active ? color : 'var(--border)'}`, background: active ? `${color}22` : 'transparent',
    color: active ? color : 'var(--text-muted)', fontSize: 13, cursor: 'pointer',
  }),
}

// (v3.1.29) Bấm lại nút đang chọn = thu hồi vote. Nút "Đã mặc" đã bỏ
// theo yêu cầu của Tyler (không dùng nữa).
export default function OutfitFeedbackBar({ uid, outfit }) {
  const [vote, setVote]         = useState(null) // true | false | null
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false
    getOutfitFeedback(uid, outfit.id).then(fb => {
      if (!cancelled && fb) setVote(fb.liked)
    })
    return () => { cancelled = true }
  }, [uid, outfit.id])

  const handleVote = async (liked) => {
    if (submitting) return
    const previous = vote
    // Bấm lại nút đang chọn → thu hồi (gửi liked=null).
    const next = vote === liked ? null : liked
    setVote(next) // optimistic
    setSubmitting(true)
    try {
      await submitOutfitFeedback(outfit.id, next)
      if (next === null) showToast.success('Đã thu hồi đánh giá')
    } catch (e) {
      setVote(previous)
      showToast.error(e.message || 'Không gửi được đánh giá')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div style={s.row}>
      <div style={s.btn(vote === true, '#22C55E')} onClick={() => handleVote(true)}>👍 Thích</div>
      <div style={s.btn(vote === false, '#F43F5E')} onClick={() => handleVote(false)}>👎 Không hợp</div>
    </div>
  )
}
