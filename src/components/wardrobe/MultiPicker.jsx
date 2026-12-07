// MultiPicker — chọn NHIỀU giá trị (chip) + nhập tay giá trị ngoài danh sách.
// (v3.1.16) Mùa/dịp không còn là select đơn cố định: hoodie mặc được cả
// Thu + Đông, quần kaki be đi du lịch + đi tiệc đều được. Giá trị lưu dạng
// chuỗi nối bằng dấu phẩy ("Thu, Đông") vào cột text cũ — không cần migration.
//
// Giá trị AI điền cũng không bị cố định: matchMultiOptions lấy TẤT CẢ mục
// khớp từ season_suggestion[]/occasion_tags[] thay vì chỉ phần tử đầu.

export function splitMultiValues(value) {
  return String(value || '')
    .split(',')
    .map(v => v.trim())
    .filter(Boolean)
}

export function joinMultiValues(values) {
  return [...new Set((values || []).map(v => String(v).trim()).filter(Boolean))].join(', ')
}

// Khớp các giá trị AI trả (chuỗi, mảng, hoặc chuỗi nối dấu phẩy) với danh
// sách cố định — trả về mảng các mục khớp, theo thứ tự của options.
// Khớp khi: một bên chứa bên kia ("Thu, Đông" chứa "Thu"), hoặc có từ chung
// ("đi tiệc" khớp "Tiệc tối" nhờ từ "tiệc").
export function matchMultiOptions(aiValues, options) {
  const candidates = Array.isArray(aiValues) ? aiValues : [aiValues]
  const flat = candidates
    .flatMap(v => String(v || '').split(','))
    .map(v => v.trim().toLowerCase())
    .filter(Boolean)
  if (!flat.length) return []
  // Từ chung chung ("đi", "mùa", "mặc"...) không tính khi khớp theo từ —
  // nếu không "đi du lịch" sẽ khớp nhầm cả "Đi biển" chỉ vì cùng từ "đi".
  const STOP_WORDS = new Set(['đi', 'mặc', 'mùa', 'dịp', 'cho', 'vào', 'các', 'và', 'với', 'của'])
  const wordsOf = (s) => String(s).toLowerCase().split(/[\s,]+/)
    .filter(w => w.length >= 2 && !STOP_WORDS.has(w))
  return (options || []).filter(opt => {
    const o = String(opt).toLowerCase()
    const oWords = wordsOf(opt)
    return flat.some(c => {
      if (c.includes(o) || o.includes(c)) return true
      const cWords = wordsOf(c)
      return oWords.some(w => cWords.includes(w))
    })
  })
}

const chipBase = {
  padding: '8px 12px', borderRadius: 999, fontSize: 13, fontWeight: 600,
  border: '1px solid rgba(var(--accent-rgb),0.25)', background: 'var(--bg-elevated)',
  color: 'var(--text-muted)', cursor: 'pointer',
}
const chipOn = {
  ...chipBase, border: '1px solid var(--accent)', background: 'var(--btn-primary)', color: '#fff',
}

export default function MultiPicker({ label, value, onChange, options, hint, allowCustom = true }) {
  const selected = splitMultiValues(value)
  const toggle = (opt) => {
    const next = selected.includes(opt)
      ? selected.filter(x => x !== opt)
      : [...selected, opt]
    onChange(joinMultiValues(next))
  }
  const addCustom = (raw) => {
    const v = String(raw || '').trim()
    if (!v || selected.includes(v)) return
    onChange(joinMultiValues([...selected, v]))
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
        {label}
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {(options || []).map(opt => (
          <button
            key={opt}
            type="button"
            onClick={() => toggle(opt)}
            style={selected.includes(opt) ? chipOn : chipBase}
          >
            {selected.includes(opt) ? '✓ ' : ''}{opt}
          </button>
        ))}
      </div>
      {allowCustom && (
        <input
          type="text"
          placeholder="Khác — nhập thêm rồi Enter..."
          style={{
            width: '100%', background: 'var(--bg-elevated)', border: '1px dashed rgba(var(--accent-rgb),0.4)',
            borderRadius: 10, padding: '10px 12px', color: 'var(--text-primary)', fontSize: 14,
            outline: 'none', marginTop: 8,
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addCustom(e.target.value)
              e.target.value = ''
            }
          }}
          onBlur={e => {
            if (e.target.value.trim()) {
              addCustom(e.target.value)
              e.target.value = ''
            }
          }}
        />
      )}
      {hint && <p style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>{hint}</p>}
    </div>
  )
}
