import { useState, useEffect, useCallback, useMemo } from 'react'
import { useAuth } from '../hooks/useAuth.jsx'
import { useOnlineStatus } from '../hooks/useOnlineStatus.jsx'
import { getClothingItems, deleteClothingItem, getColorString, analyzeDeepItem } from '../services/wardrobeService'
import { normalizeCategory } from '../lib/clothingCategory'
import { wardrobeCache } from '../services/offlineCache'
import { WardrobeSkeletonGrid } from '../components/SkeletonCard'
import AddClothingModal from '../components/wardrobe/AddClothingModal'
import { showToast } from '../components/notifications/ToastNotification'

// (v3.1.13) Tab lọc theo danh mục (category) thay vì tên loại cũ:
// CLOTHING_TYPES ('Áo thun', 'Áo sơ mi'...) không khớp type form lưu
// ('T-shirt', 'Sơ mi', 'Hoodie'...) nên bấm tab ra 0 món dù tủ có đồ.
const CATEGORY_TABS = [
  { label: 'Áo', value: 'tops' },
  { label: 'Quần', value: 'pants' },
  { label: 'Đầm/Váy', value: 'dresses' },
  { label: 'Áo khoác', value: 'outerwear' },
  { label: 'Giày/Dép', value: 'footwear' },
  { label: 'Phụ kiện', value: 'accessories' },
  { label: 'Mũ/Nón', value: 'headwear' },
]
const CATEGORY_LABELS = CATEGORY_TABS.map(t => t.label)

export default function WardrobePage() {
  const { user, isPremium } = useAuth()
  const isOnline = useOnlineStatus()

  const [items, setItems] = useState([])
  const [filter, setFilter] = useState('Tất cả')
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [error, setError] = useState('')
  const [selectedItem, setSelectedItem] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [bgError] = useState('')
  // (v3.1.31) Phân tích sâu trong khung chi tiết món đồ (trước đây nút này
  // chỉ có trong form thêm đồ nên món đã lưu không dùng được).
  const [deepInsight, setDeepInsight] = useState(null)
  const [deepLoading, setDeepLoading] = useState(false)

  // Đổi món đang xem → reset gợi ý sâu của món cũ.
  useEffect(() => {
    setDeepInsight(null)
    setDeepLoading(false)
  }, [selectedItem?.id])

  const handleDeepAnalyze = async () => {
    if (!selectedItem || !isPremium || deepLoading) return
    setDeepLoading(true)
    setDeepInsight(null)
    try {
      const em = selectedItem.enhancedMetadata || {}
      const analysis = {
        type: selectedItem.type,
        color: selectedItem.color,
        material: em.material || null,
        fit: em.fit || null,
        pattern: selectedItem.pattern || em.pattern || null,
        display_name: selectedItem.displayName || selectedItem.type,
        season_suggestion: selectedItem.season ? [selectedItem.season] : [],
        occasion_tags: selectedItem.occasion ? [selectedItem.occasion] : [],
      }
      const result = await analyzeDeepItem(selectedItem.imageUrl || selectedItem.image_url, analysis)
      setDeepInsight(result?.deepInsight || null)
    } catch (e) {
      showToast.error(e?.message || 'Không gợi ý được lúc này. Thử lại sau.')
    } finally {
      setDeepLoading(false)
    }
  }

  const [fromCache, setFromCache] = useState(false)

  const load = useCallback(async (bust = false) => {
    if (!user) return
    setLoading(true)
    setError('')
    setFromCache(false)

    if (!isOnline) {
      try {
        const cached = await wardrobeCache.load(user.uid)
        setItems(cached)
        setFromCache(cached.length > 0)
        if (cached.length === 0) setError('Mất kết nối mạng. Chưa có dữ liệu tủ đồ offline.')
      } catch { setError('Mất kết nối và không có dữ liệu cache.') }
      setLoading(false)
      return
    }

    try {
      const data = await getClothingItems(user.uid, { bust })
      setItems(data)
      wardrobeCache.save(user.uid, data).catch(() => {})
    } catch (e) {
      console.error('Load wardrobe error:', e)
      const cached = await wardrobeCache.load(user.uid).catch(() => [])
      if (cached.length > 0) {
        setItems(cached); setFromCache(true)
        setError('Không tải được dữ liệu mới — đang hiển thị bản đã lưu.')
      } else {
        setError('Không thể tải tủ đồ. Vui lòng thử lại.')
      }
    } finally {
      setLoading(false)
    }
  }, [user, isOnline])

  useEffect(() => { load() }, [load])

  // (v3.1.27) Đồng bộ tủ đồ tức thì (Premium): useAuth mở kênh realtime
  // trên clothing_items — có thay đổi (thêm/sửa/xoá, kể cả từ thiết bị
  // khác) thì tải lại tủ ngay. Debounce 800ms để 1 lần thay đổi không
  // kéo theo nhiều lần tải. Free không có kênh này nên không ảnh hưởng.
  useEffect(() => {
    let timer = null
    const onChanged = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { load(true) }, 800)
    }
    window.addEventListener('lama:wardrobeChanged', onChanged)
    return () => {
      window.removeEventListener('lama:wardrobeChanged', onChanged)
      if (timer) clearTimeout(timer)
    }
  }, [load])

  const filtered = useMemo(() => {
    if (filter === 'Tất cả') return items
    const cat = CATEGORY_TABS.find(t => t.label === filter)
    // (v3.1.16) Món cũ lưu thiếu category (đường tắt bỏ qua bước chọn nhóm)
    // vẫn hiện đúng tab nhờ suy ra nhóm từ loại đồ — vd. "Quần cargo" → pants.
    return items.filter(i => cat
      ? (i.category === cat.value || (!i.category && normalizeCategory(null, i.type, i.custom_type) === cat.value))
      : i.type === filter)
  }, [items, filter])

  // Chỉ tab danh mục — món không có category vẫn thấy ở 'Tất cả'.
  const standardTabs = CATEGORY_LABELS
  const filterTabs = ['Tất cả', ...CATEGORY_LABELS]

  const handleDeleteRequest = (item) => setConfirmDeleteId(item.id)

  const handleDelete = async (item) => {
    setConfirmDeleteId(null)
    setDeleting(item.id)
    try {
      await deleteClothingItem(item.id, item.imagePublicId)

      setItems(prev => {
        const next = prev.filter(i => i.id !== item.id)
        const isCustomType = filter !== 'Tất cả' && !standardTabs.includes(filter)
        if (isCustomType && !next.some(i => i.type === filter)) {
          setFilter('Tất cả')
        }
        return next
      })

      showToast.success('Đã xóa món đồ')
    } catch (e) {
      console.error('Delete item error:', e)
      showToast.error('Không thể xóa. Vui lòng thử lại.')
    } finally {
      setDeleting(null)
    }
  }

  if (!user) return <div>Loading...</div>

  return (
    <div style={s.page}>
      {}
      <div style={s.header}>
        <h1 className="animate__animated animate__fadeInDown" style={s.title}>👔 Tủ Đồ Của Tôi</h1>
        <div>
          <button onClick={() => setShowAdd(true)} style={s.addBtn}>
            ➕ Thêm Món Đồ
          </button>
          <button onClick={() => load(true)} style={s.refreshBtn} disabled={loading}>
            🔄 Làm mới
          </button>
        </div>
      </div>

      {fromCache && (
        <p style={{ textAlign: 'center', fontSize: 12, color: 'var(--gold)', margin: '0 0 4px' }}>
          📦 Đang hiển thị dữ liệu đã lưu offline
        </p>
      )}
      {error && <div style={s.error}>{error}</div>}

      {}
      <div style={s.filterTabs}>
        {filterTabs.map(tab => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            style={{
              ...s.tab,
              ...(filter === tab && s.tabActive),
            }}
          >
            {tab}
          </button>
        ))}
      </div>

      {}
      {loading ? (
        <WardrobeSkeletonGrid count={6} />
      ) : filtered.length === 0 ? (
        <div style={s.empty}>
          <p>Chưa có món đồ nào {filter !== 'Tất cả' && `loại ${filter}`}</p>
          <button onClick={() => setShowAdd(true)} style={s.addBtn}>
            Thêm ngay
          </button>
        </div>
      ) : (
        <div style={s.grid}>
          {filtered.map(item => (
            <div key={item.id} style={s.card}>
              <img src={item.imageUrl || item.image_url} alt={item.type} style={s.image} onError={e => { e.currentTarget.style.display = 'none' }} />
              <div style={s.info}>
                <p style={s.type}>{item.displayName || item.type}</p>
                <p style={s.color}>{getColorString(item.color)}</p>
              </div>
              <div style={s.actions}>
                <button
                  onClick={() => setSelectedItem(item)}
                  style={s.detailBtn}
                >
                  👁️ Chi tiết
                </button>
                <button
                  onClick={() => handleDeleteRequest(item)}
                  disabled={deleting === item.id}
                  style={{
                    ...s.deleteBtn,
                    opacity: deleting === item.id ? 0.5 : 1,
                  }}
                >
                  {deleting === item.id ? '...' : '🗑️'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {}
      {confirmDeleteId && (
        <div style={s.modal}>
          <div style={s.modalContent}>
            <p>Bạn chắc chắn muốn xóa?</p>
            <div style={s.modalActions}>
              <button onClick={() => setConfirmDeleteId(null)} style={s.cancelBtn}>
                Hủy
              </button>
              <button
                onClick={() => {
                  const item = items.find(i => i.id === confirmDeleteId)
                  handleDelete(item)
                }}
                style={s.confirmBtn}
              >
                Xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {}
      {showAdd && (
        <AddClothingModal
          onClose={() => setShowAdd(false)}
          onSuccess={() => {
            setShowAdd(false)
            load(true)
          }}
        />
      )}

      {}
      {selectedItem && (
        <div style={s.modal}>
          <div style={s.modalContent}>
            <img src={selectedItem.imageUrl || selectedItem.image_url} alt="" style={s.largeImage} onError={e => { e.currentTarget.style.display = 'none' }} />
            <p><strong>Tên:</strong> {selectedItem.displayName || selectedItem.type}</p>
            <p><strong>Loại:</strong> {selectedItem.type}</p>
            <p><strong>Màu:</strong> {getColorString(selectedItem.color)}</p>
            <p><strong>Họa tiết:</strong> {selectedItem.pattern || selectedItem.enhancedMetadata?.pattern || '—'}</p>

            {bgError && <p style={s.bgError}>{bgError}</p>}

            {/* (v3.1.31) Phân tích sâu — gợi ý outfit từ chính tủ đồ. */}
            <div style={{ marginTop: 12, textAlign: 'left' }}>
              <button
                onClick={handleDeepAnalyze}
                disabled={deepLoading || !isPremium || !isOnline}
                style={{
                  width: '100%', padding: '10px', borderRadius: 10, fontSize: 13, fontWeight: 600,
                  border: '1px solid rgba(var(--gold-rgb),.4)',
                  background: (isPremium && isOnline) ? 'rgba(var(--gold-rgb),0.08)' : 'transparent',
                  color: (isPremium && isOnline) ? 'var(--gold)' : 'var(--text-muted)',
                  cursor: (isPremium && isOnline && !deepLoading) ? 'pointer' : 'not-allowed',
                  opacity: deepLoading ? 0.7 : 1,
                }}
              >
                {deepLoading ? '✨ Đang gợi ý outfit từ tủ đồ của bạn...' : isPremium ? '✨ Gợi ý outfit từ tủ đồ của bạn' : '✨ Gợi ý outfit từ tủ đồ — 🔒 Chỉ Premium'}
              </button>
              {!isPremium && (
                <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '6px 0 0', textAlign: 'center' }}>Nâng cấp Premium để dùng</p>
              )}
            </div>
            {deepInsight && (
              <div style={{ background: 'rgba(var(--gold-rgb),0.07)', border: '1px solid rgba(var(--gold-rgb),0.3)', borderRadius: 12, padding: 12, marginTop: 12, textAlign: 'left' }}>
                <p style={{ color: 'var(--gold)', fontWeight: 700, fontSize: 14, margin: '0 0 8px' }}>✨ Phân tích sâu — mặc món này với gì trong tủ của bạn</p>
                {(deepInsight.outfit_ideas || []).map((idea, i) => (
                  <div key={i} style={{ background: 'var(--surface-subtle)', borderRadius: 10, padding: 10, marginBottom: 8 }}>
                    <p style={{ fontWeight: 600, fontSize: 13, margin: '0 0 2px', color: 'var(--text-primary)' }}>{idea.title}{idea.occasion ? <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> · {idea.occasion}</span> : null}</p>
                    <p style={{ fontSize: 13, color: 'var(--accent-light)', margin: '0 0 2px' }}>{(idea.items || []).join(' + ')}</p>
                    {idea.note && <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, fontStyle: 'italic' }}>{idea.note}</p>}
                  </div>
                ))}
                {(deepInsight.color_matches?.length > 0) && (
                  <p style={{ fontSize: 13, color: 'var(--text-primary)', margin: '0 0 6px' }}>🎨 Hợp màu: <span style={{ color: 'var(--accent-light)' }}>{deepInsight.color_matches.join(', ')}</span></p>
                )}
                {(deepInsight.care_tips?.length > 0) && (
                  <div style={{ margin: '0 0 6px' }}>
                    {deepInsight.care_tips.map((tip, i) => (
                      <p key={i} style={{ fontSize: 13, color: 'var(--accent-light)', margin: '0 0 2px' }}>🧺 {tip}</p>
                    ))}
                  </div>
                )}
                {deepInsight.style_note && (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0, fontStyle: 'italic' }}>{deepInsight.style_note}</p>
                )}
              </div>
            )}

            <button onClick={() => setSelectedItem(null)} style={s.closeBtn}>
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const s = {
  page:         { padding: '16px 16px 96px', minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)' },
  header:       { display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', paddingTop: 28 },
  title:        { fontSize: 24, fontWeight: 700, margin: 0 },
  addBtn:       { background: 'var(--btn-primary)', color: '#fff', border: 'none', borderRadius: 50, padding: '10px 16px', cursor: 'pointer' },
  refreshBtn:   { background: 'transparent', border: '1px solid var(--accent)', color: 'var(--accent)', borderRadius: 50, padding: '10px 16px', marginLeft: 8, cursor: 'pointer' },
  error:        { background: '#FEE2E2', color: '#991B1B', padding: '12px 16px', borderRadius: 12, marginBottom: 16 },
  filterTabs:   { display: 'flex', gap: 8, marginBottom: 20, overflowX: 'auto', paddingBottom: 8 },
  tab:          { background: 'transparent', border: '1px solid var(--text-muted)', color: 'var(--text-muted)', borderRadius: 50, padding: '8px 14px', cursor: 'pointer', whiteSpace: 'nowrap' },
  tabActive:    { background: 'var(--btn-primary)', borderColor: 'var(--btn-primary)', color: '#fff' },
  empty:        { textAlign: 'center', padding: '40px 20px' },
  grid:         { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 12 },
  card:         { background: 'var(--bg-primary)', borderRadius: 12, overflow: 'hidden', cursor: 'pointer' },
  image:        { width: '100%', aspectRatio: '1', objectFit: 'cover' },
  info:         { padding: '8px', fontSize: 12 },
  type:         { margin: 0, fontWeight: 600, color: 'var(--accent-light)' },
  color:        { margin: 0, fontSize: 11, color: 'var(--text-muted)' },
  actions:      { display: 'flex', gap: 4, padding: '8px' },
  detailBtn:    { flex: 1, background: 'rgba(var(--accent-rgb),0.2)', border: 'none', borderRadius: 8, color: 'var(--accent)', cursor: 'pointer', fontSize: 12 },
  deleteBtn:    { background: 'rgba(239,68,68,0.2)', border: 'none', borderRadius: 8, color: '#EF4444', cursor: 'pointer', fontSize: 12, padding: '4px 8px' },
  modal:        { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  modalContent: { background: 'var(--bg-primary)', borderRadius: 16, padding: 20, maxWidth: 400, maxHeight: '80vh', overflow: 'auto' },
  modalActions: { display: 'flex', gap: 8, marginTop: 16 },
  cancelBtn:    { flex: 1, background: 'transparent', border: '1px solid var(--accent)', color: 'var(--accent)', borderRadius: 50, padding: '10px 16px', cursor: 'pointer' },
  confirmBtn:   { flex: 1, background: '#EF4444', border: 'none', color: '#fff', borderRadius: 50, padding: '10px 16px', cursor: 'pointer' },
  largeImage:   { width: '100%', borderRadius: 8, marginBottom: 12 },
  bgRemoveBtn:  { width: '100%', background: 'var(--btn-primary)', color: '#fff', border: 'none', borderRadius: 50, padding: '10px 16px', cursor: 'pointer', marginTop: 12 },
  bgError:      { color: '#F87171', fontSize: 12, marginTop: 8 },
  closeBtn:     { width: '100%', background: 'transparent', border: '1px solid var(--accent)', color: 'var(--accent)', borderRadius: 50, padding: '10px 16px', cursor: 'pointer', marginTop: 8 },
}
