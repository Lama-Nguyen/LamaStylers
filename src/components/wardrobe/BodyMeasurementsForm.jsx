import { useState } from 'react'
import { useAuth } from '../../hooks/useAuth.jsx'
import { saveBodyMeasurements, saveGender } from '../../services/userService'

const FIELDS = [
  { key: 'height',   label: 'Chiều cao (cm)',        placeholder: '165' },
  { key: 'weight',   label: 'Cân nặng (kg)',          placeholder: '55'  },
  { key: 'chest',    label: 'Vòng ngực (cm)',          placeholder: '88'  },
  { key: 'waist',    label: 'Vòng eo (cm)',            placeholder: '68'  },
  { key: 'hips',     label: 'Vòng hông (cm)',          placeholder: '95'  },
  { key: 'inseam',   label: 'Dài chân trong (cm)',    placeholder: '75'  },
  { key: 'shoulder', label: 'Rộng vai (cm)',           placeholder: '38'  },
  { key: 'sleeve',   label: 'Dài tay (cm)',            placeholder: '58'  },
]

export default function BodyMeasurementsForm({ onSaved, isSettings = false }) {
  const { user, profile, refreshProfile } = useAuth()
  // Số đo được lưu trong profile.bodyMeasurements (không phải field gốc của profile).
  const saved0 = profile?.bodyMeasurements || {}
  const [data, setData] = useState({
    height:   saved0.height   || '',
    weight:   saved0.weight   || '',
    chest:    saved0.chest    || '',
    waist:    saved0.waist    || '',
    hips:     saved0.hips     || '',
    inseam:   saved0.inseam   || '',
    shoulder: saved0.shoulder || '',
    sleeve:   saved0.sleeve   || '',
  })
  const [gender, setGender] = useState(profile?.gender || '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const handleSave = async () => {
    if (!data.height || !data.weight || !data.chest || !data.waist || !data.hips) {
      return setError('Vui lòng điền ít nhất: chiều cao, cân nặng, ngực, eo, hông')
    }
    setLoading(true)
    try {
      await saveBodyMeasurements(user.uid, data)
      if (gender) await saveGender(user.uid, gender)
      await refreshProfile()
      setSaved(true)
      setTimeout(() => onSaved && onSaved(), 800)
    } catch (e) {
      console.error('Lưu số đo cơ thể thất bại:', e)
      setError('Lưu thất bại. Thử lại.')
    }
    finally { setLoading(false) }
  }

  return (
    <div>
      {!isSettings && (
        <div style={{ background: 'rgba(var(--accent-rgb),0.1)', border: '1px solid rgba(var(--accent-rgb),0.3)', borderRadius: 10, padding: 12, marginBottom: 16 }}>
          <p style={{ color: 'var(--accent-light)', fontSize: 13 }}>
            ✦ Nhập số đo để AI phối đồ chính xác hơn. 5 trường đầu là bắt buộc.
          </p>
        </div>
      )}

      <div role="radiogroup" aria-label="Giới tính" style={{ marginBottom: 16 }}>
        <label className="label" style={{ fontSize: 12 }}>Giới tính (tuỳ chọn — để gợi ý mua đồ đúng đối tượng)</label>
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          {[['male', 'Nam'], ['female', 'Nữ'], ['other', 'Khác']].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={gender === v}
              onClick={() => setGender(v)}
              style={{
                padding: '8px 16px', borderRadius: 999, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                border: gender === v ? '1px solid var(--accent)' : '1px solid rgba(var(--accent-rgb),0.35)',
                background: gender === v ? 'var(--btn-primary-dark)' : 'var(--bg-elevated)', color: gender === v ? '#fff' : 'var(--accent-light)',
              }}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
        {FIELDS.map(({ key, label, placeholder }) => (
          <div key={key}>
            <label className="label" style={{ fontSize: 12 }}>{label}</label>
            <input className="input-field" type="number" placeholder={placeholder}
              value={data[key]} onChange={e => setData(d => ({ ...d, [key]: e.target.value }))} />
          </div>
        ))}
      </div>

      {error && <p className="error-text" style={{ marginBottom: 12 }}>{error}</p>}

      <button className="btn-primary" onClick={handleSave} disabled={loading}>
        {loading ? 'Đang lưu...' : saved ? '✓ Đã lưu!' : 'Lưu số đo'}
      </button>

      {!isSettings && (
        <button className="btn-secondary" onClick={() => onSaved && onSaved()}
          style={{ marginTop: 10 }}>
          Bỏ qua lần này
        </button>
      )}
    </div>
  )
}
