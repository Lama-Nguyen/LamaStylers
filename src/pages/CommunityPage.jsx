import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../hooks/useAuth.jsx'
import { getOutfits } from '../services/outfitService'
import { getClothingItems } from '../services/wardrobeService'
import { CATEGORY_LABELS } from '../lib/clothingCategory'
import {
  getCommunityFeed, createCommunityPost, toggleCommunityLike,
  toggleCommunitySave, getCommunityComments, addCommunityComment,
  reportCommunityPost, buildBuyUrl, deleteCommunityPost,
} from '../services/communityService'
import { showToast } from '../components/notifications/ToastNotification'
import { OutfitSkeletonList } from '../components/SkeletonCard'

const FILTERS = [
  { value: 'latest', label: 'Mới nhất' },
  { value: 'featured', label: 'Nổi bật' },
  { value: 'saved', label: 'Đã lưu' },
]

const REPORT_REASONS = ['Nội dung không phù hợp', 'Spam / quảng cáo', 'Ảnh không phù hợp', 'Khác']

// Trang Cộng đồng: feed 3 lọc, đăng bài từ outfit, thích / lưu / bình luận / báo cáo.
// Mọi màu lấy từ token CSS (xem src/styles/global.css), không màu cứng.
export default function CommunityPage() {
  const { user } = useAuth()
  const [filter, setFilter] = useState('latest')
  const [posts, setPosts] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [composerOpen, setComposerOpen] = useState(false)
  // (v3.1.16) Chặn bấm đúp Thích/Lưu (trước đây bấm nhanh 2 lần = lưu rồi
  // huỷ lưu ngay) và dùng chung cho trạng thái đang xoá bài.
  const [busyPostId, setBusyPostId] = useState(null)

  const load = useCallback((nextCursor = null, append = false) => {
    if (!user) return
    if (append) setLoadingMore(true)
    else { setLoading(true); setLoadError('') }
    getCommunityFeed({ filter, cursor: nextCursor, limit: 20 })
      .then(({ posts: rows, nextCursor }) => {
        setPosts(prev => (append ? [...prev, ...rows] : rows))
        setCursor(nextCursor)
      })
      .catch(e => {
        console.error('Lỗi tải cộng đồng:', e)
        if (!append) setLoadError('Không thể tải cộng đồng. Vui lòng thử lại.')
      })
      .finally(() => { setLoading(false); setLoadingMore(false) })
  }, [user, filter])

  useEffect(() => { setPosts([]); setCursor(null); load(null, false) }, [load])

  const patchPost = (id, patch) =>
    setPosts(prev => prev.map(p => (p.id === id ? { ...p, ...patch } : p)))

  const handleLike = async (post) => {
    if (busyPostId === post.id) return
    setBusyPostId(post.id)
    patchPost(post.id, { liked: !post.liked, likes_count: post.likes_count + (post.liked ? -1 : 1) })
    try {
      const res = await toggleCommunityLike(post.id)
      patchPost(post.id, { liked: res.liked, likes_count: res.likes_count })
    } catch (e) {
      console.error('Thích thất bại:', e)
      patchPost(post.id, { liked: post.liked, likes_count: post.likes_count })
      showToast.error('Không thể thích bài lúc này. Thử lại.')
    } finally {
      setBusyPostId(null)
    }
  }

  const handleSave = async (post) => {
    if (busyPostId === post.id) return
    setBusyPostId(post.id)
    patchPost(post.id, { saved: !post.saved, saves_count: post.saves_count + (post.saved ? -1 : 1) })
    try {
      const res = await toggleCommunitySave(post.id)
      patchPost(post.id, { saved: res.saved, saves_count: res.saves_count })
      if (res.saved) showToast.success('Đã lưu bài viết vào mục Đã lưu của Cộng đồng.')
    } catch (e) {
      console.error('Lưu thất bại:', e)
      patchPost(post.id, { saved: post.saved, saves_count: post.saves_count })
      showToast.error('Không thể lưu bài lúc này. Thử lại.')
    } finally {
      setBusyPostId(null)
    }
  }

  // (v3.1.16) Tác giả tự xoá bài của mình — trước đây chưa có tính năng này.
  // (v3.1.31) Bỏ window.confirm: hộp thoại hệ thống không hiện trong
  // trình duyệt nhúng/cloud nên bấm Xoá không có phản hồi. Xác nhận 2 lần
  // ngay trên nút (bấm lần 1 → hiện "Chắc chắn xoá?", bấm lần 2 mới xoá).
  const handleDelete = async (post) => {
    setBusyPostId(post.id)
    try {
      await deleteCommunityPost(post.id)
      setPosts(prev => prev.filter(p => p.id !== post.id))
      showToast.success('Đã xoá bài.')
    } catch (e) {
      console.error('Xoá bài thất bại:', e)
      showToast.error('Không thể xoá bài lúc này. Thử lại.')
    } finally {
      setBusyPostId(null)
    }
  }

  const handleReport = async (post) => {
    const reason = window.prompt(`Báo cáo bài "${post.title}" — lý do:\n${REPORT_REASONS.join('\n')}`, REPORT_REASONS[0])
    if (!reason) return
    try {
      const res = await reportCommunityPost(post.id, reason)
      showToast.success(res.hidden ? 'Đã báo cáo. Bài đã bị ẩn chờ admin xem.' : 'Đã ghi nhận báo cáo của bạn.')
    } catch (e) {
      console.error('Báo cáo thất bại:', e)
      showToast.error('Không thể báo cáo lúc này. Thử lại.')
    }
  }

  return (
    <div style={s.page}>
      <div style={s.header}>
        <h1 className="animate__animated animate__fadeInDown" style={s.title}>Cộng đồng</h1>
        <p style={s.sub}>Outfit từ mọi người — thích, lưu và mua món tương tự.</p>
      </div>

      <div style={s.filterRow} role="tablist" aria-label="Lọc feed cộng đồng">
        {FILTERS.map(f => (
          <button key={f.value} role="tab" aria-selected={filter === f.value}
            onClick={() => setFilter(f.value)}
            style={{ ...s.chip, ...(filter === f.value ? s.chipOn : {}) }}>
            {f.label}
          </button>
        ))}
        <button className="btn-primary" onClick={() => setComposerOpen(true)} style={s.postBtn}>
          + Đăng outfit
        </button>
      </div>

      {composerOpen && <Composer onClose={() => setComposerOpen(false)} onPosted={() => { setComposerOpen(false); load(null, false) }} />}

      {loading ? (
        <OutfitSkeletonList count={3} />
      ) : loadError && posts.length === 0 ? (
        <div style={s.empty}>
          <p style={{ fontSize: 36, marginBottom: 12 }}>😕</p>
          <p style={{ color: 'var(--rose)', marginBottom: 12 }}>{loadError}</p>
          <button className="btn-primary" onClick={() => load(null, false)} style={{ maxWidth: 200, margin: '0 auto' }}>Thử lại</button>
        </div>
      ) : posts.length === 0 ? (
        <div style={s.empty}>
          <p style={{ fontSize: 48, marginBottom: 12 }}>✨</p>
          <p style={{ color: 'var(--text-secondary)', marginBottom: 6 }}>Chưa có bài nào ở mục này</p>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Hãy là người đầu tiên đăng outfit của bạn</p>
        </div>
      ) : (
        <div style={s.list}>
          {posts.map(post => (
            <PostCard key={post.id} post={post} onLike={handleLike} onSave={handleSave} onReport={handleReport}
              onDelete={handleDelete} isOwner={post.user_id === user?.id} busy={busyPostId === post.id} />
          ))}
          {cursor && (
            <button className="btn-primary" disabled={loadingMore} onClick={() => load(cursor, true)} style={{ maxWidth: 240, margin: '8px auto 0' }}>
              {loadingMore ? 'Đang tải...' : 'Xem thêm'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function PostCard({ post, onLike, onSave, onReport, onDelete, isOwner, busy }) {
  const [showComments, setShowComments] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Bấm Xoá lần 1 chỉ "gác" nút xác nhận; 5 giây không bấm lần 2 thì tự huỷ.
  useEffect(() => {
    if (!confirmDelete) return
    const t = setTimeout(() => setConfirmDelete(false), 5000)
    return () => clearTimeout(t)
  }, [confirmDelete])
  return (
    <article className="card" style={s.card}>
      <div style={s.imgRow}>
        {(post.itemImages || []).slice(0, 4).map((img, i) => (
          <img key={i} src={img} alt={`Món đồ ${i + 1}`} style={s.itemImg}
            onError={e => { e.currentTarget.style.display = 'none' }} />
        ))}
        {(!post.itemImages || post.itemImages.length === 0) && (
          <div style={s.noImg}>👗</div>
        )}
      </div>
      <div style={s.postHead}>
        {post.authorAvatar ? (
          <img src={post.authorAvatar} alt="" style={s.avatar}
            onError={e => { e.currentTarget.style.display = 'none' }} />
        ) : (
          <span style={s.avatarFallback}>{(post.authorName || 'T')[0].toUpperCase()}</span>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={s.postTitle}>{post.title}</p>
          <p style={s.postMeta}>bởi {post.authorName || 'thành viên'} · {post.likes_count} thích · {post.saves_count} lưu</p>
          {(post.authorHeight || post.authorWeight) && (
            <p style={s.postMeta}>📏 {post.authorHeight ? `${post.authorHeight}cm` : ''}{post.authorHeight && post.authorWeight ? ' · ' : ''}{post.authorWeight ? `${post.authorWeight}kg` : ''}</p>
          )}
          {post.tags?.length > 0 && (
            <p style={s.tags}>{post.tags.map(t => `#${t}`).join(' ')}</p>
          )}
        </div>
      </div>
      {(post.items || []).length > 0 && (
        <div style={s.itemsBox}>
          {post.items.map((item, i) => (
            <div key={i} style={s.itemRow}>
              <span style={{ flex: 1 }}>{item.keyword}{item.category ? ` · ${item.category}` : ''}</span>
              <a href={buildBuyUrl('shopee', item.keyword)} target="_blank" rel="sponsored noopener noreferrer" style={s.buyBtn}>Mua · Shopee</a>
            </div>
          ))}
        </div>
      )}
      <p style={s.affNote}>Bài có liên kết tiếp thị — giá lấy trực tiếp trên sàn, không hiển thị giá cố định.</p>
      <div style={s.actions}>
        <button onClick={() => onLike(post)} disabled={busy} aria-label="Thích" style={s.actionBtn}>{post.liked ? '❤️' : '🤍'} {post.likes_count}</button>
        <button onClick={() => onSave(post)} disabled={busy} aria-label="Lưu bài viết" style={s.actionBtn}>{post.saved ? '🔖 Đã lưu bài viết' : '🔖 Lưu bài viết'} {post.saves_count}</button>
        <button onClick={() => setShowComments(v => !v)} aria-label="Bình luận" style={s.actionBtn}>💬 {post.comments_count || 0}</button>
        <button onClick={() => onReport(post)} aria-label="Báo cáo" style={s.actionBtn}>🚩 Báo cáo</button>
        {isOwner && (
          <button
            onClick={() => {
              if (!confirmDelete) { setConfirmDelete(true); return }
              setConfirmDelete(false)
              onDelete(post)
            }}
            disabled={busy}
            aria-label="Xoá bài"
            style={{ ...s.actionBtn, ...(confirmDelete ? { background: '#DC2626', color: '#fff' } : {}) }}
          >
            {confirmDelete ? '⚠️ Chắc chắn xoá?' : '🗑️ Xoá'}
          </button>
        )}
      </div>
      {showComments && <Comments postId={post.id} />}
    </article>
  )
}

function Comments({ postId }) {
  const { user, profile } = useAuth()
  const [comments, setComments] = useState([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    getCommunityComments(postId)
      .then(({ comments: rows }) => setComments(rows))
      .catch(e => { console.error('Lỗi tải bình luận:', e); setError('Không tải được bình luận.') })
      .finally(() => setLoading(false))
  }, [postId])
  const submit = async () => {
    if (!text.trim()) return
    try {
      const res = await addCommunityComment(postId, text.trim())
      // Server đã trả kèm tên + avatar, nhưng gắn thêm tên/avatar hiện tại
      // để chắc chắn bình luận mới hiện đúng ngay cả khi profile chưa đồng bộ.
      setComments(prev => [{
        ...res.comment,
        authorName: res.comment.authorName || profile?.name || user?.email || '',
        authorAvatar: res.comment.authorAvatar || profile?.avatar_url || '',
      }, ...prev])
      setText('')
    } catch (e) {
      console.error('Bình luận thất bại:', e)
      showToast.error('Không thể bình luận lúc này. Thử lại.')
    }
  }
  return (
    <div style={s.commentsBox}>
      {loading ? <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Đang tải bình luận...</p>
        : error ? <p style={{ color: 'var(--rose)', fontSize: 13 }}>{error}</p>
        : comments.map(c => (
          <div key={c.id} style={s.commentRowItem}>
            {c.authorAvatar ? (
              <img src={c.authorAvatar} alt="" style={s.avatarSm}
                onError={e => { e.currentTarget.style.display = 'none' }} />
            ) : (
              <span style={s.avatarSmFallback}>{(c.authorName || 'T')[0].toUpperCase()}</span>
            )}
            <p style={{ ...s.comment, margin: 0, flex: 1 }}><strong>{c.authorName || 'thành viên'}:</strong> {c.content}</p>
          </div>
        ))}
      <div style={s.commentRow}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Viết bình luận..."
          maxLength={500} style={s.commentInput} onKeyDown={e => { if (e.key === 'Enter') submit() }} />
        <button className="btn-primary" onClick={submit} disabled={!text.trim()} style={s.commentBtn}>Gửi</button>
      </div>
    </div>
  )
}

function Composer({ onClose, onPosted }) {
  const { user } = useAuth()
  const [outfits, setOutfits] = useState([])
  const [wardrobe, setWardrobe] = useState([])
  const [outfitId, setOutfitId] = useState('')
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState('')
  const [showTags, setShowTags] = useState(false)
  const [items, setItems] = useState([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!user) return
    getOutfits(user.uid).then(setOutfits).catch(e => console.error('Lỗi tải outfit:', e))
    getClothingItems(user.uid).then(setWardrobe).catch(e => console.error('Lỗi tải tủ đồ:', e))
  }, [user])
  // (v3.1.29) Giản hoá đăng bài: chọn outfit → món đồ + tiêu đề tự điền sẵn,
  // user chỉ sửa lại nếu cần rồi bấm Đăng bài.
  const handleSelectOutfit = (id) => {
    setOutfitId(id)
    const o = outfits.find(x => x.id === id)
    if (!o) { setItems([]); return }
    if (!title.trim()) setTitle(o.routeName || o.title || '')
    const ids = Array.isArray(o.items) ? o.items : []
    const auto = ids.map(x => {
      const it = typeof x === 'string' ? wardrobe.find(w => w.id === x) : x
      if (!it) return null
      const keyword = it.display_name || it.displayName || it.type || ''
      if (!keyword) return null
      return { keyword, category: CATEGORY_LABELS[it.category] || it.category || '' }
    }).filter(Boolean)
    setItems(auto)
  }
  const submit = async () => {
    if (!outfitId) { setError('Hãy chọn một outfit để đăng.'); return }
    const picked = outfits.find(x => x.id === outfitId)
    const finalTitle = title.trim() || picked?.routeName || picked?.title || 'Outfit của tôi'
    const cleanItems = items.map(i => ({ keyword: i.keyword.trim(), category: i.category.trim() })).filter(i => i.keyword)
    if (cleanItems.length === 0) { setError('Outfit này chưa nhận diện được món nào — hãy thêm món thủ công bên dưới.'); return }
    setSending(true); setError('')
    try {
      await createCommunityPost({ outfitId, title: finalTitle, tags: tags.split(',').map(t => t.trim()).filter(Boolean), items: cleanItems })
      showToast.success('Đã gửi bài — đang chờ kiểm duyệt tự động.')
      onPosted()
    } catch (e) {
      console.error('Đăng bài thất bại:', e)
      setError(e.message || 'Không thể đăng bài lúc này. Thử lại.')
    } finally { setSending(false) }
  }
  return (
    <div style={s.composer}>
      <h2 style={s.composerTitle}>Đăng outfit lên cộng đồng</h2>
      <label style={s.label}>Outfit của bạn</label>
      <select value={outfitId} onChange={e => handleSelectOutfit(e.target.value)} style={s.input}>
        <option value="">— Chọn outfit —</option>
        {outfits.map(o => <option key={o.id} value={o.id}>{o.routeName || o.description || o.id}</option>)}
      </select>
      <label style={s.label}>Tiêu đề <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(để trống sẽ lấy tên outfit)</span></label>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="VD: Công sở nhẹ nhàng cuối tuần" maxLength={120} style={s.input} />
      <label style={s.label}>Món trong outfit — tự điền từ outfit bạn chọn, sửa lại nếu cần (không dán link)</label>
      {items.length === 0 && (
        <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '0 0 4px' }}>Chọn outfit ở trên — các món sẽ tự điền sẵn tại đây.</p>
      )}
      {items.map((item, i) => (
        <div key={i} style={s.itemEditRow}>
          <input value={item.keyword} placeholder="VD: áo sơ mi trắng nữ" style={{ ...s.input, flex: 2, marginBottom: 0 }}
            onChange={e => setItems(prev => prev.map((it, j) => (j === i ? { ...it, keyword: e.target.value } : it)))} />
          <input value={item.category} placeholder="Loại (áo/quần/giày...)" style={{ ...s.input, flex: 1, marginBottom: 0 }}
            onChange={e => setItems(prev => prev.map((it, j) => (j === i ? { ...it, category: e.target.value } : it)))} />
        </div>
      ))}
      <button onClick={() => setItems(prev => [...prev, { keyword: '', category: '' }])} style={s.addItemBtn}>+ Thêm món khác</button>
      <button type="button" onClick={() => setShowTags(v => !v)} style={{ ...s.addItemBtn, borderStyle: 'solid', marginTop: 8 }}>
        {showTags ? '▾ Ẩn thẻ tag' : '▸ Thêm thẻ tag (tuỳ chọn)'}
      </button>
      {showTags && (
        <input value={tags} onChange={e => setTags(e.target.value)} placeholder="cong-so, mua-thu (cách nhau bằng dấu phẩy)" style={s.input} />
      )}
      {error && <p style={s.errorText}>{error}</p>}
      <p style={s.affNote}>Bài đăng sẽ kèm ghi chú "Bài có liên kết tiếp thị" và link Mua được tạo từ hệ thống, không dán link tự do.</p>
      <div style={{ display: 'flex', gap: 12 }}>
        <button onClick={onClose} style={s.btnSecondary}>Hủy</button>
        <button className="btn-primary" onClick={submit} disabled={sending} style={{ flex: 1 }}>{sending ? 'Đang đăng...' : 'Đăng bài'}</button>
      </div>
    </div>
  )
}

const s = {
  page: { padding: '0 0 96px' },
  header: { marginBottom: 16 },
  title: { fontSize: 28, margin: 0, color: 'var(--text-primary)' },
  sub: { color: 'var(--text-secondary)', fontSize: 14, margin: '4px 0 0' },
  filterRow: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' },
  chip: { minHeight: 44, padding: '8px 16px', borderRadius: 50, fontSize: 14, cursor: 'pointer', background: 'var(--bg-card)', border: '1px solid var(--border-violet)', color: 'var(--text-secondary)' },
  chipOn: { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' },
  postBtn: { marginLeft: 'auto', minHeight: 44 },
  list: { display: 'flex', flexDirection: 'column', gap: 16 },
  card: { padding: 16 },
  imgRow: { display: 'flex', gap: 8, marginBottom: 12 },
  itemImg: { flex: 1, minWidth: 0, aspectRatio: '1', objectFit: 'cover', borderRadius: 'var(--radius-sm)' },
  noImg: { flex: 1, aspectRatio: '1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 32, background: 'var(--bg-elevated)', borderRadius: 'var(--radius-sm)' },
  postHead: { display: 'flex', gap: 10, justifyContent: 'space-between', alignItems: 'flex-start' },
  avatar: { width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 },
  avatarFallback: { width: 36, height: 36, borderRadius: '50%', background: 'var(--btn-primary)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 15, flexShrink: 0 },
  avatarSm: { width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 },
  avatarSmFallback: { width: 24, height: 24, borderRadius: '50%', background: 'var(--btn-primary)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 11, flexShrink: 0 },
  commentRowItem: { display: 'flex', gap: 8, alignItems: 'flex-start', margin: '6px 0' },
  postTitle: { fontWeight: 700, fontSize: 16, margin: 0, color: 'var(--text-primary)' },
  postMeta: { color: 'var(--text-muted)', fontSize: 13, margin: '4px 0 0' },
  tags: { color: 'var(--accent-light)', fontSize: 13, margin: '6px 0 0' },
  itemsBox: { marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 8 },
  itemRow: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--text-secondary)' },
  buyBtn: { background: 'var(--accent)', color: '#fff', fontSize: 13, fontWeight: 600, padding: '8px 12px', borderRadius: 10, textDecoration: 'none', whiteSpace: 'nowrap', minHeight: 44, display: 'inline-flex', alignItems: 'center' },
  affNote: { color: 'var(--text-muted)', fontSize: 12, margin: '12px 0 0' },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 12 },
  actionBtn: { minHeight: 44, padding: '8px 12px', borderRadius: 10, background: 'var(--bg-elevated)', border: '1px solid var(--border-violet)', color: 'var(--text-primary)', fontSize: 14, cursor: 'pointer' },
  commentsBox: { marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 12 },
  comment: { fontSize: 14, color: 'var(--text-secondary)', margin: '6px 0' },
  commentRow: { display: 'flex', gap: 8, marginTop: 8 },
  commentInput: { flex: 1, background: 'var(--bg-elevated)', border: '1px solid var(--border-violet)', borderRadius: 10, padding: '10px 12px', color: 'var(--text-primary)', fontSize: 14, outline: 'none' },
  commentBtn: { minHeight: 44 },
  empty: { textAlign: 'center', padding: '48px 16px' },
  composer: { background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 16, marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 8 },
  composerTitle: { fontSize: 18, margin: '0 0 4px', color: 'var(--text-primary)' },
  label: { fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 },
  input: { width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border-violet)', borderRadius: 10, padding: '10px 12px', color: 'var(--text-primary)', fontSize: 14, outline: 'none', marginBottom: 4 },
  itemEditRow: { display: 'flex', gap: 8 },
  addItemBtn: { minHeight: 44, borderRadius: 10, background: 'var(--bg-elevated)', border: '1px dashed var(--border-violet)', color: 'var(--text-secondary)', fontSize: 14, cursor: 'pointer' },
  errorText: { color: 'var(--rose)', fontSize: 13, background: 'rgba(244,63,94,0.1)', padding: '8px 12px', borderRadius: 8, margin: 0 },
  btnSecondary: { flex: 1, padding: '10px', borderRadius: 10, background: 'var(--bg-elevated)', border: 'none', color: 'var(--text-secondary)', fontSize: 14, cursor: 'pointer', minHeight: 44 },
}
