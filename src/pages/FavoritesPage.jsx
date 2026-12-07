import { useState, useEffect } from 'react'
import { useAuth } from '../hooks/useAuth.jsx'
import { getFavoriteOutfits, toggleFavorite } from '../services/outfitService'
import { getClothingItems } from '../services/wardrobeService'
import { getOutfitFit } from '../lib/fitScore'
import { showToast } from '../components/notifications/ToastNotification'
import { OutfitSkeletonList } from '../components/SkeletonCard'

export default function FavoritesPage() {
  const { user } = useAuth()
  const [outfits, setOutfits] = useState([])
  const [wardrobeItems, setWardrobeItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const load = () => {
    if (!user) return
    setLoading(true)
    setLoadError('')
    Promise.all([getFavoriteOutfits(user.uid), getClothingItems(user.uid)])
      .then(([fav, items]) => { setOutfits(fav); setWardrobeItems(items) })
      .catch(e => {
        console.error('Lỗi tải danh sách yêu thích:', e)

        setLoadError('Không thể tải danh sách yêu thích. Vui lòng thử lại.')
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [user])

  const handleUnfav = async (outfit) => {
    const originalIndex = outfits.findIndex(o => o.id === outfit.id)

    setOutfits(prev => prev.filter(o => o.id !== outfit.id))
    try {
      await toggleFavorite(outfit.id, true)
    } catch (e) {
      console.error('Bỏ yêu thích thất bại:', e)

      // Chèn lại đúng vị trí gốc (đã lưu trước khi filter) — trước đây dùng
      // so sánh outfit.id > outfit.id (id dạng chuỗi ngẫu
      // nhiên không liên quan match%/thời gian) để "đoán" vị trí, không đảm
      // bảo đúng thứ tự hiển thị ban đầu.
      setOutfits(prev => {
        const next = [...prev]
        const insertAt = Math.min(originalIndex, next.length)
        next.splice(insertAt, 0, outfit)
        return next
      })
      showToast.error('Không thể bỏ yêu thích. Thử lại.')
    }
  }

  const getMatchColor = (pct) => pct >= 80 ? '#10B981' : pct >= 60 ? 'var(--gold)' : '#F43F5E'

  // (v3.1.33) Trước đây đọc outfit.matchPercentage trực tiếp — bảng
  // outfits không có cột này nên matchPercentage luôn null → Number(null)
  // = 0 → mọi outfit yêu thích hiện 0%. Giờ dùng chung getOutfitFit
  // với trang Phối đồ (điểm AI đã lưu, không thì heuristic từ món thật).
  const getMatchPct = (outfit) => getOutfitFit(outfit, wardrobeItems).total

  return (
    <div style={{ paddingBottom: 80 }}>
      <div className="page-header">
        <h2>Yêu thích</h2>
        <span style={{ color: 'var(--text-muted)', fontSize: 14 }}>{outfits.length} outfit</span>
      </div>

      {}
      {loading ? (
        <div style={{ padding: '0 0 16px' }}><OutfitSkeletonList count={3} /></div>
      ) : loadError ? (

        <div style={{ textAlign: 'center', padding: '60px 24px' }}>
          <p style={{ fontSize: 36, marginBottom: 12 }}>😕</p>
          <p style={{ color: '#F43F5E', marginBottom: 12 }}>{loadError}</p>
          <button className="btn-primary" onClick={load} style={{ maxWidth: 200, margin: '0 auto' }}>
            Thử lại
          </button>
        </div>
      ) : outfits.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 24px' }}>
          <p style={{ fontSize: 48, marginBottom: 12 }}>🤍</p>
          <p style={{ color: 'var(--text-muted)' }}>Chưa có outfit yêu thích</p>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 6 }}>Nhấn ❤️ trên outfit bạn thích</p>
        </div>
      ) : (
        <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {outfits.map(outfit => (
            <div key={outfit.id} className="card" style={{ padding: 14 }}>
              {}
              <div style={{
                display: 'flex', gap: 8, marginBottom: 12,
                overflowX: 'auto',
                WebkitOverflowScrolling: 'touch',
                scrollbarWidth: 'none',
              }}>
                {(outfit.itemImages || []).slice(0, 4).map((img, i) => (
                  <img
                    key={i} src={img} alt={`Món đồ ${i + 1}`}
                    style={{ width: 70, height: 70, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                    onError={e => { e.currentTarget.style.display = 'none' }}
                  />
                ))}
                {(!outfit.itemImages || outfit.itemImages.length === 0) && (
                  <div style={{
                    width: 70, height: 70, borderRadius: 8, flexShrink: 0,
                    background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28,
                  }}>👗</div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{
                    fontWeight: 700, fontSize: 15,
                    fontFamily: 'Playfair Display, serif',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                    marginBottom: 3,
                  }}>
                    {outfit.routeName}
                  </p>
                  <p style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 0, lineHeight: 1.4 }}>{outfit.description}</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, paddingLeft: 8 }}>
                  <span style={{ color: getMatchColor(getMatchPct(outfit)), fontWeight: 700, fontSize: 18 }}>
                    {getMatchPct(outfit)}%
                  </span>
                  <button
                    onClick={() => handleUnfav(outfit)}
                    aria-label="Bỏ yêu thích"
                    style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', lineHeight: 1, padding: 0 }}
                  >
                    ❤️
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
