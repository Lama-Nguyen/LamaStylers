// Sparkles.jsx — (v3.1.41) Lớp sao lấp lánh trang trí toàn app.
// 12 dấu ✦ vàng/tím/hồng nhạt, vị trí cố định theo % viewport, nhấp nháy
// chậm (twinkle). Lớp fixed, pointer-events: none, z-index 2 — nằm trên
// nội dung trang nhưng dưới bottom nav (100) / modal (200). Không dùng
// emoji, không theo mùa, không tải thêm asset. Người dùng bật
// prefers-reduced-motion thì lớp này bị ẩn hẳn (xem global.css).
// Vị trí cố định (không random) để lần nào mở app cũng giống nhau và
// test được.
export const SPARKLES = [
  { top: 8, left: 6, size: 14, delay: 0, duration: 4.2, color: 'var(--gold)' },
  { top: 14, left: 88, size: 12, delay: 0.8, duration: 5, color: 'var(--accent-light)' },
  { top: 26, left: 12, size: 10, delay: 1.6, duration: 3.8, color: 'var(--gold-light)' },
  { top: 33, left: 78, size: 16, delay: 0.4, duration: 4.8, color: 'var(--gold)' },
  { top: 45, left: 4, size: 12, delay: 2.2, duration: 5.4, color: 'var(--accent-light)' },
  { top: 52, left: 92, size: 14, delay: 1.1, duration: 4.4, color: '#E85D75' },
  { top: 61, left: 16, size: 11, delay: 0.2, duration: 3.6, color: 'var(--gold)' },
  { top: 68, left: 84, size: 13, delay: 1.9, duration: 5.2, color: 'var(--gold-light)' },
  { top: 76, left: 8, size: 15, delay: 0.6, duration: 4.6, color: 'var(--accent-light)' },
  { top: 82, left: 90, size: 11, delay: 2.6, duration: 4, color: 'var(--gold)' },
  { top: 38, left: 50, size: 9, delay: 1.3, duration: 3.4, color: 'var(--gold-light)' },
  { top: 58, left: 46, size: 10, delay: 2.9, duration: 5.6, color: 'var(--accent-light)' },
]

export function isValidSparkle(s) {
  return Boolean(
    s
    && typeof s.top === 'number' && s.top >= 0 && s.top <= 100
    && typeof s.left === 'number' && s.left >= 0 && s.left <= 100
    && typeof s.size === 'number' && s.size > 0
    && typeof s.delay === 'number' && s.delay >= 0
    && typeof s.duration === 'number' && s.duration > 0
    && typeof s.color === 'string' && s.color.length > 0,
  )
}

export default function Sparkles() {
  return (
    <div className="sparkle-field" aria-hidden="true">
      {SPARKLES.map((s, i) => (
        <span
          key={i}
          className="sparkle"
          style={{
            top: `${s.top}%`,
            left: `${s.left}%`,
            fontSize: s.size,
            color: s.color,
            animationDuration: `${s.duration}s`,
            animationDelay: `${s.delay}s`,
          }}
        >
          ✦
        </span>
      ))}
    </div>
  )
}
