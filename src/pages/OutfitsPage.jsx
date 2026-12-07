import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.jsx'
import { generateOutfits, resumeOutfitJob, getOutfits, toggleFavorite, deleteOutfit, cancelOutfitJob } from '../services/outfitService'
import { getClothingItems } from '../services/wardrobeService'
import OutfitEditor from '../components/outfits/OutfitEditor'
import OutfitFeedbackBar from '../components/outfits/OutfitFeedbackBar'
import { outfitsCache } from '../services/offlineCache'
import { RewardedAd, useGenerationCredits } from '../components/ads/AdManager'
import { showToast } from '../components/notifications/ToastNotification'
import { OutfitSkeletonList } from '../components/SkeletonCard'
import { notifyOutfitCreated, notifyRewardReceived, notifyOutOfGenerations, notifyAddMoreClothes } from '../services/notificationTemplates'
import { toVietnameseErrorMessage } from '../services/errorMessages'
import { trackGenerateOutfit } from '../services/analyticsService'
import { useOnlineStatus, useRequireOnline } from '../hooks/useOnlineStatus.jsx'
import JobStatusPanel from '../components/outfits/JobStatusPanel'
import QuotaResetBanner from '../components/outfits/QuotaResetBanner'
import MissingItemsCard from '../components/MissingItemsCard'
import { isPremiumPurchaseEnabled } from '../lib/premiumVisibility'
import { getOutfitFit } from '../lib/fitScore'
import { explainFit } from '../lib/explainFit'
import { groupOutfitsByRoot } from '../lib/outfitVersions'

const OCCASION_CHIPS = [
  { emoji: '💼', label: 'Đi làm',    value: 'đi làm, phong cách công sở lịch sự' },
  { emoji: '☕', label: 'Đi chơi',   value: 'đi chơi cuối tuần, thoải mái năng động' },
  { emoji: '🎉', label: 'Dự tiệc',   value: 'dự tiệc/sự kiện, nổi bật và chỉn chu' },
  { emoji: '🌧️', label: 'Trời mưa', value: 'trời mưa, cần áo khoác hoặc chất liệu không thấm nước' },
  { emoji: '☀️', label: 'Trời nóng', value: 'thời tiết nóng, chất liệu thoáng mát' },
  { emoji: '❄️', label: 'Trời lạnh', value: 'thời tiết lạnh, cần giữ ấm' },
]

const getMatchColor = (p) => p >= 80 ? '#10B981' : p >= 60 ? 'var(--gold)' : '#F43F5E'
const safeScore = (v) => { const n = Number(v); return isNaN(n) || n < 0 ? 0 : Math.min(n, 100) }

export default function OutfitsPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isOnline  = useOnlineStatus()
  const { requireOnline } = useRequireOnline()

  const [outfits, setOutfits]               = useState([])
  // (v3.1.31) Xoá outfit — bấm lần 1 "gác" xác nhận, bấm lần 2 mới xoá.
  const [confirmDeleteOutfitId, setConfirmDeleteOutfitId] = useState(null)
  const [deletingOutfitId, setDeletingOutfitId] = useState(null)
  const [wardrobeItems, setWardrobeItems]   = useState([])
  const [editingOutfit, setEditingOutfit]   = useState(null)
  const [loading, setLoading]               = useState(true)
  const [loadError, setLoadError]           = useState('')
  const [fromCache, setFromCache]           = useState(false)
  const [generating, setGenerating]         = useState(false)
  const [genError, setGenError]             = useState('')
  const [showAd, setShowAd]                 = useState(false)
  const [selectedOccasions, setSelectedOccasions] = useState([])
  const [jobStatus, setJobStatus]           = useState({ status: 'validating', message: '' })
  const pollingControllerRef = useRef(null)
  const currentJobIdRef = useRef(null)
  // (v3.1.33) Giải thích điểm phù hợp: id outfit đang mở phần "Vì sao chỉ X%?"
  const [showFitWhyId, setShowFitWhyId]     = useState(null)
  // (v3.1.33) Phối thêm phụ kiện & mũ: chỉ khi bật thì outfit mới có
  // tối đa 1 mũ + 2 phụ kiện; mặc định chỉ quần + áo + giày.
  const [includeExtras, setIncludeExtras]   = useState(false)
  // (v3.1.33) Chỉ hiện phiên bản mới nhất của mỗi outfit (các phiên bản
  // cũ do "Chỉnh sửa outfit" tạo ra không hiện thành thẻ riêng nữa).
  const visibleOutfits = useMemo(() => groupOutfitsByRoot(outfits), [outfits])

  const { credits, dailyLimit, isPremium, consume, add, syncAfterGenerate } = useGenerationCredits('generateOutfits')

  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setLoadError('')
    setFromCache(false)

    if (!isOnline) {

      try {
        const cached = await outfitsCache.load(user.uid)
        setOutfits(cached)
        setFromCache(cached.length > 0)
        if (cached.length === 0) setLoadError('Mất kết nối mạng. Chưa có dữ liệu offline.')
      } catch {
        setLoadError('Mất kết nối mạng và không có dữ liệu cache.')
      }
      setLoading(false)
      return
    }

    try {
      const data = await getOutfits(user.uid)
      setOutfits(data)
      outfitsCache.save(user.uid, data).catch(() => {})
      getClothingItems(user.uid).then(setWardrobeItems).catch(e => console.error('Lỗi tải tủ đồ cho editor:', e))
    } catch (e) {
      console.error('Lỗi tải outfit:', e)

      const cached = await outfitsCache.load(user.uid).catch(() => [])
      if (cached.length > 0) {
        setOutfits(cached)
        setFromCache(true)
        setLoadError('Không tải được dữ liệu mới — đang hiển thị bản lưu cục bộ.')
      } else {
        setLoadError('Không thể tải danh sách outfit. Vui lòng thử lại.')
      }
    } finally {
      setLoading(false)
    }
  }, [user, isOnline])

  useEffect(() => { load() }, [load])
  useEffect(() => () => pollingControllerRef.current?.abort(), [])

  // (v3.1.13) Resume job phối đồ sau khi thoát trang/reload: jobId được lưu
  // vào localStorage lúc tạo (xem doGenerate); vào lại trang trong 30 phút
  // thì poll tiếp thay vì mất tiến độ.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    const key = `lama_outfit_job_${user.uid}`
    let saved = null
    try { saved = JSON.parse(localStorage.getItem(key) || 'null') } catch { saved = null }
    if (!saved?.jobId || !saved?.startedAt) return
    if (Date.now() - saved.startedAt > 30 * 60_000) {
      localStorage.removeItem(key)
      return
    }
    const controller = new AbortController()
    pollingControllerRef.current = controller
    currentJobIdRef.current = saved.jobId
    setGenerating(true)
    setGenError('')
    if (Array.isArray(saved.occasions)) setSelectedOccasions(saved.occasions)
    setJobStatus({ status: 'processing', message: 'Đang tiếp tục theo dõi tác vụ phối đồ…' })
    resumeOutfitJob(
      user.uid,
      saved.jobId,
      Array.isArray(saved.occasions) && saved.occasions.length > 0 ? saved.occasions.join('; ') : null,
      (progress) => { if (!cancelled) setJobStatus(progress) },
      controller.signal,
      saved.startedAt,
    ).then(async ({ outfits: newOutfits, count }) => {
      if (cancelled) return
      localStorage.removeItem(key)
      await load()
      showToast.success(`✨ Đã tạo ${count || newOutfits.length} outfit mới!`)
      syncAfterGenerate()
      setSelectedOccasions([])
    }).catch((e) => {
      if (cancelled || e.name === 'AbortError') return
      localStorage.removeItem(key)
      setGenError(toVietnameseErrorMessage(e, 'Không thể tiếp tục tác vụ phối đồ.'))
    }).finally(() => {
      if (cancelled) return
      if (pollingControllerRef.current === controller) pollingControllerRef.current = null
      setGenerating(false)
    })
    return () => { cancelled = true; controller.abort() }
    // Chỉ chạy 1 lần khi vào trang (user đã có); load/syncAfterGenerate ổn định.
  }, [user])

  const doGenerate = async () => {
    try {
      requireOnline()
    } catch {
      add(1)
      const msg = 'Không có kết nối mạng. Vui lòng thử lại sau. (Lượt dùng đã được hoàn lại)'
      setGenError(msg); showToast.error(msg)
      return
    }

    const controller = new AbortController()
    pollingControllerRef.current = controller
    setGenerating(true)
    setGenError('')
    setJobStatus({ status: 'validating', message: 'Đang kiểm tra tủ đồ...' })

    try {
      const userText = [
        ...(selectedOccasions.length > 0 ? [selectedOccasions.join('; ')] : []),
        ...(includeExtras ? ['thêm phụ kiện và mũ'] : []),
      ].join('; ') || null

      const { outfits: syncOutfits, count, contextFallback, isJob } =
        await generateOutfits(
          user.uid,
          userText,
          (progress) => setJobStatus(progress),
          controller.signal,
          // (v3.1.13) Lưu jobId ngay khi tạo để thoát trang/reload vẫn resume được.
          (jobId) => {
            currentJobIdRef.current = jobId
            try {
              localStorage.setItem(`lama_outfit_job_${user.uid}`, JSON.stringify({
                jobId, startedAt: Date.now(), occasions: selectedOccasions,
              }))
            } catch { /* localStorage đầy/không khả dụng: chỉ mất resume, không chặn tạo outfit */ }
          },
        )

      // Job kết thúc (xong/lỗi do server trả) → xóa key resume.
      try { localStorage.removeItem(`lama_outfit_job_${user.uid}`) } catch { /* localStorage không khả dụng: chỉ mất resume */ }

      if (isJob) {
        await load()
      } else {
        setOutfits(prev => [...syncOutfits, ...prev])
        outfitsCache.save(user.uid, [...syncOutfits, ...outfits]).catch(() => {})
      }

      const createdCount = isJob ? count : syncOutfits.length
      trackGenerateOutfit(isPremium)
      showToast.success(`✨ Đã tạo ${createdCount} outfit mới!`)
      syncAfterGenerate()
      if (contextFallback) showToast.info('💡 Tủ đồ chưa đủ gắn nhãn đúng mùa/dịp — outfit lấy từ toàn tủ đồ.')
      await notifyOutfitCreated(user.uid, syncOutfits?.map(o => o.routeName) ?? [])

      // Không còn gửi email outfit (Resend đã gỡ) — thông báo trong app
      // đã được gửi ở notifyOutfitCreated phía trên.
      setSelectedOccasions([])
    } catch (e) {
      if (e.name === 'AbortError') return
      // Job lỗi thật (không phải do thoát trang) → xóa key resume để lần sau
      // không resume lại một job đã fail.
      try { localStorage.removeItem(`lama_outfit_job_${user.uid}`) } catch { /* localStorage không khả dụng: chỉ mất resume */ }
      if (e.safeToRefund !== false) add(1)
      const isTooFewItems = e.message?.includes('ít nhất 2')
      const refundNote = e.safeToRefund === false ? '' : ' (Lượt dùng đã được hoàn lại)'
      const msg = e.message?.includes('API Key')
        ? '⚠️ ' + e.message
        : isTooFewItems
          ? 'Tủ đồ cần ít nhất 2 món để phối đồ.' + refundNote
          : toVietnameseErrorMessage(e, 'Không thể tạo outfit.') + refundNote
      setGenError(msg); showToast.error(msg)

      if (isTooFewItems && user?.uid) {
        const gateKey = `lama_stylers_notif_addmore_${user.uid}`
        const today = new Date().toDateString()
        if (localStorage.getItem(gateKey) !== today) {
          localStorage.setItem(gateKey, today)
          notifyAddMoreClothes(user.uid).catch(() => {})
        }
      }
    } finally {
      if (pollingControllerRef.current === controller) pollingControllerRef.current = null
      setGenerating(false)
    }
  }

  const handleGenerate = async () => {
    if (consume()) { await doGenerate() }
    else { setShowAd(true); await notifyOutOfGenerations(user.uid) }
  }

  // (v3.1.33) Hủy tạo outfit đang kẹt: dừng poll + báo server hủy job
  // và nhả lock để tạo lại ngay (không chờ stale detection 5 phút).
  const handleCancelGenerate = async () => {
    const jobId = currentJobIdRef.current
    pollingControllerRef.current?.abort()
    if (jobId) await cancelOutfitJob(jobId)
    try { localStorage.removeItem(`lama_outfit_job_${user.uid}`) } catch { /* ignore */ }
    currentJobIdRef.current = null
    setGenerating(false)
    setGenError('Đã hủy tạo outfit.')
  }

  const handleReward = async (count) => {
    add(count); setShowAd(false)
    showToast.success(`🎁 +${count} lượt! Đang tạo outfit...`)
    await notifyRewardReceived(user.uid, count)
    if (consume()) { await doGenerate() }
    else { showToast.error('Không thể trừ lượt. Vui lòng thử lại.') }
  }

  const handleFav = async (outfit) => {
    const prev = outfit.isFavorite
    setOutfits(list => list.map(o => o.id === outfit.id ? { ...o, isFavorite: !prev } : o))
    try { await toggleFavorite(outfit.id, prev) }
    catch {
      setOutfits(list => list.map(o => o.id === outfit.id ? { ...o, isFavorite: prev } : o))
      showToast.error('Không thể cập nhật yêu thích.')
    }
  }

  const toggleOccasion = (v) =>
    setSelectedOccasions(p => p.includes(v) ? p.filter(x => x !== v) : [...p, v])

  return (
    <div style={{ paddingBottom: 80 }}>

      {}
      <div className="page-header animate__animated animate__fadeInDown">
        <h2>Phối đồ AI</h2>
        <span className={isPremium ? 'badge-premium' : credits === 0 ? 'badge-empty' : 'badge-default'}>
          {isPremium ? '⭐ ∞ lượt' : `${credits}/${dailyLimit} lượt`}
        </span>
      </div>

      {}
      {fromCache && (
        <p style={s.cacheBadge}>📦 Đang hiển thị dữ liệu đã lưu offline</p>
      )}

      {}
      {genError && <p style={s.errText}>{genError}</p>}

      {}
      {credits === 0 && !generating ? (
        <QuotaResetBanner
          onWatchAd={() => setShowAd(true)}
          onUpgrade={isPremiumPurchaseEnabled() ? () => navigate('/settings?section=premium') : undefined}
        />
      ) : (
        <>
          {}
          <JobStatusPanel
            visible={generating}
            status={jobStatus.status}
            message={jobStatus.message}
            progress={jobStatus.progress}
            onCancel={handleCancelGenerate}
          />

          {}
          {!generating && (
            <div style={s.chips}>
              {OCCASION_CHIPS.map(chip => {
                const active = selectedOccasions.includes(chip.value)
                return (
                  <button key={chip.value} onClick={() => toggleOccasion(chip.value)}
                    style={{ ...s.chip, ...(active ? s.chipOn : {}) }}>
                    {chip.emoji} {chip.label}
                  </button>
                )
              })}
              <button onClick={() => setIncludeExtras(v => !v)}
                style={{ ...s.chip, ...(includeExtras ? s.chipOn : {}) }}
                aria-pressed={includeExtras}>
                🎒 Phối thêm phụ kiện &amp; mũ
              </button>
            </div>
          )}

          {}
          <div style={s.genArea}>
            <button
              className="btn-primary"
              onClick={handleGenerate}
              disabled={generating || !isOnline}
              style={{ maxWidth: 320, margin: '0 auto', opacity: (generating || !isOnline) ? 0.6 : 1 }}
            >
              {generating
                ? <span style={s.btnRow}><span style={s.miniSpin} />Đang xử lý...</span>
                : !isOnline ? '📡 Mất kết nối mạng'
                : '✨ Tạo outfit mới'}
            </button>
            {!generating && (
              <p style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', margin: '8px 0 0', lineHeight: 1.5 }}>
                💡 Thả ❤️ để lưu outfit — outfit không được yêu thích sẽ biến mất khi bạn tạo đợt mới.
              </p>
            )}
          </div>
        </>
      )}

      <MissingItemsCard source="outfit" />
      <RewardedAd trigger={showAd} onReward={handleReward} onClose={() => setShowAd(false)} />

      {}
      {loading ? (
        <div style={{ padding: '0 0 16px' }}><OutfitSkeletonList count={3} /></div>
      ) : loadError && outfits.length === 0 ? (
        <div style={s.empty}>
          <p style={{ fontSize: 36, marginBottom: 12 }}>😕</p>
          <p style={{ color: '#F43F5E', marginBottom: 12 }}>{loadError}</p>
          <button className="btn-primary" onClick={load} style={{ maxWidth: 200, margin: '0 auto' }}>Thử lại</button>
        </div>
      ) : outfits.length === 0 ? (
        <div style={s.empty}>
          <p style={{ fontSize: 48, marginBottom: 12 }}>✨</p>
          <p style={{ color: 'var(--text-muted)', marginBottom: 6 }}>Chưa có outfit nào</p>
          <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Thêm quần áo vào tủ và tạo outfit đầu tiên</p>
        </div>
      ) : (
        <div style={s.list}>
          {visibleOutfits.map(({ outfit, versionCount }) => {
            // (v3.1.29) Điểm AI đã lưu (nếu có), không thì heuristic từ món đồ thật — không còn 0%.
            const fit = getOutfitFit(outfit, wardrobeItems)
            const matchPct = fit.total
            const fitWhyOpen = showFitWhyId === outfit.id
            const fitWhy = fitWhyOpen ? explainFit(fit, outfit, wardrobeItems) : null
            return (
              <div key={outfit.id} className="card" style={s.outfitCard}>
                {}
                <div style={s.imgRow}>
                  {(outfit.itemImages || []).slice(0, 4).map((img, i) => (
                    <img key={i} src={img} alt={`Món đồ ${i + 1}`} style={s.itemImg}
                      onError={e => { e.currentTarget.style.display = 'none' }} />
                  ))}
                  {(!outfit.itemImages || outfit.itemImages.length === 0) && (
                    <div style={s.noImg}>👗</div>
                  )}
                </div>

                {}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={s.routeName}>{outfit.routeName}</p>
                    {versionCount > 1 && (
                      <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: '0 0 8px' }}>
                        📚 Phiên bản {outfit.versionNumber || versionCount} · {versionCount} phiên bản
                      </p>
                    )}
                    <p style={s.desc}>{outfit.description}</p>
                  </div>
                  <button style={s.favBtn} onClick={() => handleFav(outfit)}
                    aria-label={outfit.isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}>
                    {outfit.isFavorite ? '❤️' : '🤍'}
                  </button>
                </div>

                {}
                <div style={s.scoreBox}>
                  <div style={s.scoreHeader}>
                    <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Độ phù hợp tổng thể</span>
                    <span style={{ color: getMatchColor(matchPct), fontWeight: 700, fontSize: 20 }}>{matchPct}%</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {[['color','Màu sắc'],['proportion','Tỉ lệ'],['material','Chất liệu'],['style','Phong cách']].map(([k, l]) => {
                      const sc = safeScore(fit.scores[k])
                      return (
                        <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={s.scoreLabel}>{l}</span>
                          <div className="score-bar" style={{ flex: 1 }}>
                            <div className="score-bar-fill" style={{ width: `${sc}%` }} />
                          </div>
                          <span style={s.scoreVal}>{sc}%</span>
                        </div>
                      )
                    })}
                  </div>
                  {/* (v3.1.33) Giải thích vì sao chỉ X% + gợi ý cắt/đổi form. */}
                  <button
                    type="button"
                    onClick={() => setShowFitWhyId(fitWhyOpen ? null : outfit.id)}
                    style={{ background: 'none', border: 'none', color: 'var(--accent-light)', fontSize: 12.5, fontWeight: 600, padding: '10px 0 0', cursor: 'pointer', textAlign: 'left' }}
                  >
                    {fitWhyOpen ? '▾ Ẩn giải thích' : `💡 Vì sao chỉ ${matchPct}%?`}
                  </button>
                  {fitWhyOpen && fitWhy && (
                    <div style={{ marginTop: 8, borderTop: '1px solid var(--surface-subtle)', paddingTop: 8 }}>
                      {fitWhy.lines.map((ln, i) => (
                        <p key={i} style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '0 0 6px', lineHeight: 1.5 }}>
                          <b style={{ color: 'var(--text-primary)' }}>{ln.label} {ln.value}%:</b> {ln.text}
                        </p>
                      ))}
                      {fitWhy.suggestions.map((sg, i) => (
                        <p key={`s${i}`} style={{ fontSize: 12.5, color: 'var(--gold-light)', margin: '6px 0 0', lineHeight: 1.5 }}>
                          ✂️ {sg}
                        </p>
                      ))}
                    </div>
                  )}
                </div>

                <OutfitFeedbackBar uid={user.uid} outfit={outfit} />

                <button
                  style={{
                    width: '100%', marginTop: 12, padding: '9px', borderRadius: 10,
                    border: '1px dashed var(--bg-elevated)', background: 'transparent', color: 'var(--text-muted)',
                    fontSize: 12.5, cursor: 'pointer',
                  }}
                  onClick={() => setEditingOutfit(outfit)}
                >
                  ✏️ Chỉnh sửa outfit này
                </button>
                <button
                  style={{
                    width: '100%', marginTop: 8, padding: '9px', borderRadius: 10, fontSize: 12.5,
                    border: confirmDeleteOutfitId === outfit.id ? '1px solid #DC2626' : '1px dashed var(--bg-elevated)',
                    background: confirmDeleteOutfitId === outfit.id ? '#DC2626' : 'transparent',
                    color: confirmDeleteOutfitId === outfit.id ? '#fff' : 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                  disabled={deletingOutfitId === outfit.id}
                  onClick={async () => {
                    if (confirmDeleteOutfitId !== outfit.id) {
                      setConfirmDeleteOutfitId(outfit.id)
                      setTimeout(() => setConfirmDeleteOutfitId(cur => cur === outfit.id ? null : cur), 5000)
                      return
                    }
                    setConfirmDeleteOutfitId(null)
                    setDeletingOutfitId(outfit.id)
                    try {
                      await deleteOutfit(outfit.id)
                      setOutfits(prev => prev.filter(o => o.id !== outfit.id))
                      showToast.success('Đã xoá outfit.')
                    } catch (e) {
                      showToast.error(e?.message || 'Không thể xoá outfit lúc này. Thử lại.')
                    } finally {
                      setDeletingOutfitId(null)
                    }
                  }}
                >
                  {deletingOutfitId === outfit.id ? 'Đang xoá...' : confirmDeleteOutfitId === outfit.id ? '⚠️ Chắc chắn xoá?' : '🗑️ Xoá outfit này'}
                </button>
              </div>
            )
          })}
        </div>
      )}

      {editingOutfit && (
        <OutfitEditor
          outfit={editingOutfit}
          allItems={wardrobeItems}
          onClose={() => setEditingOutfit(null)}
          onSaved={() => { setEditingOutfit(null); load() }}
        />
      )}
    </div>
  )
}

const s = {
  cacheBadge: { textAlign: 'center', fontSize: 12, color: 'var(--gold)', margin: '0 16px 8px' },
  errText:    { color: '#F43F5E', fontSize: 13, textAlign: 'center', padding: '0 16px 8px', margin: 0 },

  chips:   { display: 'flex', flexWrap: 'wrap', gap: 8, padding: '0 16px 12px', justifyContent: 'center' },
  chip:    { display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 20, fontSize: 12.5, fontWeight: 600, background: 'var(--surface-subtle)', border: '1px solid var(--surface-subtle)', color: 'var(--text-muted)', cursor: 'pointer' },
  chipOn:  { background: 'rgba(var(--accent-rgb),0.25)', border: '1px solid rgba(var(--accent-rgb),0.5)', color: 'var(--accent-light)' },

  genArea:  { padding: '12px 16px', display: 'flex', flexDirection: 'column' },
  btnRow:   { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 },
  miniSpin: { width: 16, height: 16, flexShrink: 0, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.75s linear infinite' },

  empty:     { textAlign: 'center', padding: '60px 24px' },
  list:      { padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 16 },
  outfitCard:{ padding: 16 },

  imgRow:   { display: 'flex', gap: 8, marginBottom: 14, overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none' },
  itemImg:  { width: 80, height: 80, borderRadius: 10, objectFit: 'cover', flexShrink: 0 },
  noImg:    { fontSize: 40, width: 80, height: 80, flexShrink: 0, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-elevated)' },

  routeName:  { fontWeight: 700, fontSize: 16, fontFamily: 'Playfair Display, serif', marginBottom: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  desc:       { color: 'var(--text-muted)', fontSize: 13, marginBottom: 12, lineHeight: 1.5 },
  favBtn:     { background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', padding: '0 0 0 8px', flexShrink: 0 },

  scoreBox:    { background: 'var(--bg-elevated)', borderRadius: 10, padding: 12 },
  scoreHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  scoreLabel:  { width: 70, fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 },
  scoreVal:    { width: 32, fontSize: 12, color: 'var(--accent-light)', textAlign: 'right', flexShrink: 0 },
}
