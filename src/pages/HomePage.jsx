import { useState, useEffect } from 'react'
import { useAuth } from '../hooks/useAuth.jsx'
import { useNavigate } from 'react-router-dom'
import { getClothingItems } from '../services/wardrobeService'
import { getFavoriteOutfits } from '../services/outfitService'
import { getWeatherForLocation, getSavedWeatherLocation } from '../services/weatherService'
import { rankOutfitsToday, pickOutfitToday, todayKey } from '../lib/outfitToday'
import { isPremiumPurchaseEnabled } from '../lib/premiumVisibility'
import WeatherWidget from '../components/weather/WeatherWidget'
import OrnamentDivider from '../components/decor/OrnamentDivider'
import ThemeToggle from '../components/ThemeToggle'

// Trang chủ — thiết kế lại 2026-11-29 (Atelier):
// nhãn eyebrow vàng, tiêu đề serif nghiêng, hero gradient mận + viền vàng,
// thẻ điều hướng có vòng tròn icon vàng, nút Premium gradient vàng.
// (repo-2026, polish theo unslop: icon emoji → SVG line 1 set, H1 là câu hỏi
// "Hôm nay bạn muốn mặc gì?" thay cho lời chào, bỏ gradient ở nút Premium.)

// Icon line 1 set (stroke 1.75, 22px, kiểu lucide) — thay emoji 👗✨❤️📊.
// Mỗi thẻ giữ màu accent riêng để phân biệt nhóm (xem spec-repo-2026 §1A A3).
function NavIcon({ kind, color }) {
  const common = {
    width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none',
    stroke: color, strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true,
  }
  if (kind === 'wardrobe') return (
    <svg {...common}><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" /></svg>
  )
  if (kind === 'outfits') return (
    <svg {...common}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" /></svg>
  )
  if (kind === 'favorites') return (
    <svg {...common}><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>
  )
  return (
    <svg {...common}><path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M8 17v-4" /><path d="M13 17V8" /><path d="M18 17v-7" /></svg>
  )
}

export default function HomePage() {
  const { user, profile, isPremium } = useAuth()
  const navigate = useNavigate()
  // Nút mua Premium tạm ẩn trên deploy công khai (SePay chưa cấu hình).
  const premiumPurchaseEnabled = isPremiumPurchaseEnabled()

  const displayName = profile?.name || user?.user_metadata?.name || 'bạn'

  // (v3.1.33) "Outfit nên mặc hôm nay" thay cho "Outfit gần đây": chọn
  // từ outfit yêu thích, chấm theo thời tiết + độ thường nhật, không lặp
  // lại outfit hôm trước. Lựa chọn hôm nay lưu ở localStorage để mở
  // lại trong ngày vẫn gợi ý đúng 1 outfit.
  const [todayRanked, setTodayRanked]     = useState([])
  const [todayIdx, setTodayIdx]           = useState(0)
  const [todayState, setTodayState]       = useState('loading') // loading | ready | no-favorites
  const [itemCount, setItemCount]         = useState(null)
  const [loadError, setLoadError]         = useState(false)
  const todayPick = todayRanked[todayIdx] || null

  useEffect(() => {
    if (!user?.uid) return
    let active = true
    const key = `lama_outfit_today_${user.uid}`

    const load = async () => {
      try {
        const [items, favorites] = await Promise.all([
          getClothingItems(user.uid),
          getFavoriteOutfits(user.uid),
        ])
        if (!active) return
        setItemCount(items.length)
        if (!favorites.length) { setTodayState('no-favorites'); return }

        let weather = null
        try {
          const loc = getSavedWeatherLocation()
          if (loc) {
            const res = await getWeatherForLocation(loc.type === 'city' ? loc.name : { latitude: loc.latitude, longitude: loc.longitude })
            if (res?.available && res.weather) weather = res.weather
          }
        } catch { /* không có thời tiết: gợi ý theo độ thường nhật */ }
        if (!active) return

        const today = todayKey()
        let stored = null
        try { stored = JSON.parse(localStorage.getItem(key) || 'null') } catch { stored = null }
        let ranked
        let idx = 0
        if (stored?.date === today && stored?.outfitId) {
          ranked = rankOutfitsToday(favorites, items, weather)
          const found = ranked.findIndex((r) => r.outfit?.id === stored.outfitId)
          idx = found >= 0 ? found : 0
        } else {
          const pick = pickOutfitToday(favorites, items, weather, stored?.outfitId || null)
          ranked = pick?.ranked || []
          idx = ranked.findIndex((r) => r.outfit?.id === pick?.outfit?.id)
          if (idx < 0) idx = 0
          try { localStorage.setItem(key, JSON.stringify({ date: today, outfitId: ranked[idx]?.outfit?.id || null })) } catch { /* ignore */ }
        }
        setTodayRanked(ranked)
        setTodayIdx(idx)
        setTodayState('ready')
      } catch (e) {
        console.error('Lỗi tải dữ liệu HomePage:', e)
        if (active) setLoadError(true)
      }
    }
    load()

    return () => { active = false }
  }, [user?.uid])

  const cycleTodayPick = () => {
    if (todayRanked.length < 2) return
    const next = (todayIdx + 1) % todayRanked.length
    setTodayIdx(next)
    try {
      localStorage.setItem(`lama_outfit_today_${user.uid}`, JSON.stringify({ date: todayKey(), outfitId: todayRanked[next]?.outfit?.id || null }))
    } catch { /* ignore */ }
  }

  const today = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric' })

  const cards = [
    { icon: 'wardrobe', label: 'Tủ đồ', desc: 'Quản lý quần áo', path: '/wardrobe', accent: 'var(--accent)' },
    { icon: 'outfits', label: 'Phối đồ AI', desc: 'Gợi ý outfit', path: '/outfits', accent: '#EC4899' },
    { icon: 'favorites', label: 'Yêu thích', desc: 'Outfit đã lưu', path: '/favorites', accent: '#E85D75' },
    { icon: 'analysis', label: 'Phân tích', desc: 'Style của bạn', path: '/style-analysis', accent: '#06B6D4' },
  ]

  return (
    <div style={{ padding: '24px 16px 100px', minHeight: '100vh' }}>
      {/* Hero chào mừng — repo-2026 A4 (unslop): H1 là câu hỏi chính của trang,
          lời chào + ngày xuống dòng phụ, không greeting headline. */}
      <div className="animate__animated animate__fadeIn" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div className="eyebrow">Lama Stylers · Atelier</div>
          <ThemeToggle />
        </div>
        <div className="gold-rule" />
        <h1 style={{ fontSize: 28, fontWeight: 700, color: 'var(--text-primary)', margin: '4px 0 0', lineHeight: 1.2 }}>
          Hôm nay bạn muốn <span className="serif-accent" style={{ color: 'var(--gold-light)' }}>mặc gì?</span>
          {isPremium && <span className="chip-gold" style={{ marginLeft: 8, verticalAlign: 'middle' }}>✦ Premium</span>}
        </h1>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 8 }}>
          Xin chào {displayName} · {today}
        </p>
      </div>

      {/* Thời tiết theo khu vực user chọn (v3.1.7) — tự tải khi mở trang chủ */}
      <WeatherWidget />

      {/* Lỗi tải dữ liệu — trước đây chỉ console.error, trang im lặng */}
      {loadError && (
        <div role="alert" style={{ background: 'rgba(232,93,117,0.12)', border: '1px solid rgba(232,93,117,0.4)', borderRadius: 16, padding: '14px 16px', marginBottom: 16, fontSize: 14, color: 'var(--text-primary)' }}>
          Không tải được dữ liệu. Kiểm tra mạng rồi thử lại.
          <button type="button" onClick={() => window.location.reload()} style={{ marginLeft: 12, background: 'none', border: 'none', color: 'var(--gold-light)', fontWeight: 700, cursor: 'pointer' }}>Thử lại →</button>
        </div>
      )}

      {/* Tủ đồ trống */}
      {itemCount === 0 && (
        <button
          type="button"
          onClick={() => navigate('/wardrobe')}
          className="atelier-hero"
          style={{ padding: '24px 20px', marginBottom: 20, textAlign: 'center', cursor: 'pointer', width: '100%', color: 'inherit' }}
        >
          <div style={{ fontSize: 32, marginBottom: 8 }}>📸</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
            Tủ đồ đang trống
          </div>
          <div style={{ fontSize: 13, color: 'var(--gold-light)' }}>
            Chụp món đồ đầu tiên để bắt đầu →
          </div>
        </button>
      )}

      {/* (v3.1.33) Outfit nên mặc hôm nay — chọn từ outfit yêu thích,
          chấm theo thời tiết + độ thường nhật, không lặp outfit hôm qua. */}
      {todayState === 'ready' && todayPick && (
        <div className="atelier-card animate__animated animate__fadeIn" style={{ padding: 16, marginBottom: 20 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>Outfit nên mặc hôm nay</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: -8 }}>
              {(todayPick.outfit.itemImages || []).slice(0, 4).map((url, i) => (
                <img key={i} src={url} alt="" loading="lazy"
                  style={{
                    width: 44, height: 44, borderRadius: 10, objectFit: 'cover',
                    border: '2px solid var(--bg-card)', marginLeft: i > 0 ? -14 : 0,
                  }} />
              ))}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: "'Playfair Display', serif" }}>
                {todayPick.outfit.routeName || 'Outfit của bạn'}
              </div>
              <div style={{ fontSize: 12, color: '#34D399', marginTop: 2 }}>
                Hợp hôm nay: {todayPick.total}/100
                {todayPick.weatherScore !== null
                  ? ` · Thời tiết ${todayPick.weatherScore}/100 · Thường nhật ${todayPick.everydayScore}/100`
                  : ` · Thường nhật ${todayPick.everydayScore}/100 (chưa có thời tiết)`}
              </div>
            </div>
            <button type="button" onClick={() => navigate('/outfits')}
              style={{ background: 'none', border: 'none', color: 'var(--gold-light)', fontSize: 18, cursor: 'pointer' }} aria-label="Xem tất cả outfit">
              ›
            </button>
          </div>
          <div style={{ marginTop: 10 }}>
            {todayPick.reasons.slice(0, 3).map((r, i) => (
              <p key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 4px', lineHeight: 1.5 }}>• {r}</p>
            ))}
          </div>
          {todayRanked.length > 1 && (
            <button type="button" onClick={cycleTodayPick}
              style={{ marginTop: 6, background: 'none', border: '1px solid rgba(var(--gold-rgb),0.4)', borderRadius: 999, color: 'var(--gold-light)', fontSize: 12, fontWeight: 700, padding: '6px 12px', cursor: 'pointer' }}>
              Đổi gợi ý khác
            </button>
          )}
        </div>
      )}
      {todayState === 'no-favorites' && (
        <button
          type="button"
          onClick={() => navigate('/outfits')}
          className="atelier-card animate__animated animate__fadeIn"
          style={{ padding: 16, marginBottom: 20, cursor: 'pointer', width: '100%', color: 'inherit', textAlign: 'left' }}
        >
          <div className="eyebrow" style={{ marginBottom: 10 }}>Outfit nên mặc hôm nay</div>
          <div style={{ fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.5 }}>
            Thả tim cho outfit bạn thích để nhận gợi ý “Hôm nay mặc gì” mỗi ngày.
          </div>
          <div style={{ fontSize: 13, color: 'var(--gold-light)', marginTop: 6 }}>
            Xem outfit →
          </div>
        </button>
      )}

      {/* Nút hành động nhanh: Hôm nay mặc gì */}
      <button
        type="button"
        onClick={() => navigate('/outfits')}
        className="btn-primary"
        style={{ marginBottom: 20 }}
      >
        Hôm nay mặc gì? — Phối đồ AI
      </button>

      {/* (v3.1.41) Dải phân cách trang trí giữa CTA và thẻ điều hướng */}
      <OrnamentDivider />

      {/* Thẻ điều hướng */}
      <div className="stagger-fade" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 24 }}>
        {cards.map(c => (
          <button
            key={c.path}
            onClick={() => navigate(c.path)}
            className="atelier-card"
            style={{ padding: '20px 16px', cursor: 'pointer', textAlign: 'left' }}
          >
            <div style={{
              width: 44, height: 44, borderRadius: '50%', marginBottom: 12,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: `${c.accent}1A`, border: `1px solid ${c.accent}55`,
            }}><NavIcon kind={c.icon} color={c.accent === 'var(--accent)' ? 'var(--accent-light)' : c.accent} /></div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', fontFamily: "'Playfair Display', serif" }}>{c.label}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              {c.path === '/wardrobe' && itemCount !== null
                ? `${itemCount} món đồ`
                : c.desc}
            </div>
          </button>
        ))}
      </div>

      {/* Premium — ẩn trên deploy công khai khi SePay chưa cấu hình */}
      {!isPremium && premiumPurchaseEnabled && (
        <button
          type="button"
          onClick={() => navigate('/settings')}
          style={{
            /* repo-2026 A2: nền phẳng var(--gold), bỏ gradient vàng. */
            background: 'var(--gold)',
            border: 'none',
            borderRadius: 16, padding: '16px 20px',
            cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12,
            width: '100%', color: 'var(--bg-primary)', textAlign: 'left',
            boxShadow: 'var(--shadow)',
          }}
        >
          <span style={{ fontSize: 28 }}>✦</span>
          <div>
            <div style={{ fontSize: 15, fontWeight: 800 }}>Nâng lên Premium</div>
            <div style={{ fontSize: 12, opacity: 0.75 }}>Mở khóa AI nâng cao &amp; không giới hạn</div>
          </div>
          <span style={{ marginLeft: 'auto', fontSize: 18 }}>›</span>
        </button>
      )}
    </div>
  )
}
