import { useState, useEffect } from 'react'
import { fetchAffiliateSuggestions, trackAffiliateClick } from '../services/affiliateService'

const ICONS = { tops: '👕', pants: '👖', footwear: '👟', accessories: '👜', headwear: '🧢' }

// Khối "Tủ đang thiếu N món" — chỉ hiện khi tủ thật sự thiếu và đã cấu hình affiliate.
export default function MissingItemsCard({ source = 'analysis' }) {
  const [cards, setCards] = useState([])

  useEffect(() => {
    let alive = true
    fetchAffiliateSuggestions()
      .then(r => { if (alive) setCards(Array.isArray(r?.cards) ? r.cards : []) })
      .catch(() => {}) // tính năng phụ: lỗi thì im lặng, không ảnh hưởng trang
    return () => { alive = false }
  }, [])

  if (cards.length === 0) return null

  return (
    <section aria-label="Gợi ý món còn thiếu" className="card" style={{ margin: '20px 16px 0' }}>
      <h3 style={{ fontSize: 16, fontFamily: 'Playfair Display, serif', marginBottom: 10 }}>
        🛍️ Tủ đang thiếu {cards.length} món
      </h3>

      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cards.map(c => (
          <li key={c.id} style={{ background: 'var(--bg-elevated)', borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span aria-hidden="true" style={{ fontSize: 26 }}>{ICONS[c.category] || '🛍️'}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ color: 'var(--accent-light)', fontWeight: 600, fontSize: 14 }}>{c.title}</div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, lineHeight: 1.4 }}>{c.reason}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {c.links.map(l => (
                <a
                  key={l.market}
                  href={l.url}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                  onClick={() => trackAffiliateClick({ market: l.market, category: c.category, keyword: c.keyword, source })}
                  style={{
                    padding: '8px 16px', borderRadius: 999, background: 'var(--btn-primary-dark)', color: '#fff',
                    fontSize: 13, fontWeight: 600, textDecoration: 'none',
                  }}
                >
                  Tìm trên {l.label}
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <p style={{ color: 'var(--text-secondary)', fontSize: 11, margin: '10px 0 0' }}>
        Liên kết tiếp thị — Lama Stylers có thể nhận hoa hồng khi bạn mua hàng, giá bạn trả không đổi.
      </p>
    </section>
  )
}
