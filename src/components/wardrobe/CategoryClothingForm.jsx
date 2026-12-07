import { useState, useEffect } from 'react'
import { getSuggestion, CATEGORY_DEFAULT_TYPES, FOOTWEAR_DEFAULT_SHOE_FORM } from '../../lib/typeMapping'
import { FOOTWEAR_KINDS, FOOTWEAR_SHOE_FORMS, FOOTWEAR_SANDAL_TYPES } from '../../services/wardrobeService'
import MultiPicker from './MultiPicker'

const TOPS_TYPES     = ['T-shirt', 'Polo', 'Sơ mi', 'Hoodie', 'Sweater', 'Cardigan', 'Tank top', 'Croptop', 'Áo len', 'Áo ba lỗ', 'Áo hai dây', 'Áo yếm', 'Áo trễ vai', 'Áo peplum', 'Áo gile', 'Khác']
const TOPS_FITS      = ['Ôm body', 'Regular', 'Relaxed', 'Oversized', 'Boxy', 'Cropped', 'Slim', 'Baggy']
const TOPS_SLEEVES   = ['Tay ngắn', 'Tay dài', 'Tay lửng', 'Sát nách', 'Không tay', 'Tay phồng', 'Tay loe']
const TOPS_COLLARS   = ['Tròn', 'Cổ bẻ', 'Cổ trụ', 'Cổ lọ', 'V-neck', 'Cổ vuông', 'Cổ thuyền', 'Cổ tim', 'Cổ yếm', 'Khác']
const SHOULDERS      = ['Regular', 'Drop shoulder']

const PANTS_TYPES    = ['Short', 'Jeans', 'Baggy Jeans', 'Kaki', 'Jogger', 'Tây', 'Quần âu', 'Quần ống rộng', 'Quần ống loe', 'Quần culottes', 'Quần legging', 'Quần cargo', 'Quần đũi', 'Khác']
const DRESSES_TYPES  = ['Đầm suông', 'Đầm body', 'Đầm maxi', 'Đầm midi', 'Váy liền', 'Áo dài', 'Chân váy', 'Váy chữ A', 'Váy xòe', 'Váy xếp ly', 'Đầm hai dây', 'Đầm xòe', 'Yếm váy', 'Khác']
const OUTERWEAR_TYPES = ['Áo khoác dạ', 'Trench coat', 'Parka', 'Puffer', 'Blazer', 'Denim jacket', 'Bomber', 'Áo khoác gió', 'Áo khoác da', 'Áo khoác len', 'Áo mưa', 'Áo gile', 'Áo khoác kaki', 'Áo khoác nỉ', 'Khác']
const PANTS_FITS     = ['Ôm', 'Regular', 'Relaxed', 'Suông', 'Rộng', 'Slim', 'Baggy', 'Khác']

const ACC_TYPES      = ['Dây chuyền', 'Vòng tay', 'Nhẫn', 'Đồng hồ', 'Kính mát', 'Kính gọng', 'Thắt lưng', 'Túi xách', 'Balo', 'Khăn', 'Bông tai', 'Choker', 'Túi đeo chéo', 'Ví', 'Găng tay', 'Tất', 'Cà vạt', 'Cài áo', 'Khác']
const ACC_STYLES     = ['Casual', 'Formal', 'Streetwear', 'Vintage', 'Minimalist', 'Khác']

// (v3.1.29) "Phân loại phụ" để trống khiến user không biết điền gì —
// giờ là select loại chi tiết theo từng loại phụ kiện + ô "Khác" tự nhập.
const ACC_SUB_BY_TYPE = {
  'Dây chuyền': ['Mặt ngôi sao', 'Mặt tròn', 'Mặt chữ', 'Mặt đá', 'Dây xích', 'Dây mảnh', 'Khác'],
  'Choker': ['Dây da', 'Dây kim loại', 'Dây vải', 'Mặt dây', 'Khác'],
  'Vòng tay': ['Dây da', 'Dây kim loại', 'Hạt đá', 'Vòng cứng', 'Khác'],
  'Nhẫn': ['Nhẫn trơn', 'Nhẫn mặt đá', 'Nhẫn chữ', 'Nhẫn đôi', 'Khác'],
  'Bông tai': ['Dáng dài', 'Dáng tròn', 'Nụ đinh', 'Kẹp', 'Khác'],
  'Đồng hồ': ['Dây da', 'Dây kim loại', 'Dây cao su', 'Mặt tròn', 'Mặt vuông', 'Khác'],
  'Thắt lưng': ['Da', 'Vải', 'Kim loại', 'Khác'],
  'Khăn': ['Khăn quàng', 'Khăn bandana', 'Khăn lụa', 'Khác'],
}
const ACC_SUB_DEFAULT = ['Dây dài', 'Dây ngắn', 'Mặt dây', 'Khác']

// (v3.1.29) Kích cỡ phụ kiện phải cụ thể theo loại — ô size chung chung
// "Free size, S/M/L..." khiến user không biết điền gì (VD: vòng cổ thì
// cần dài dây, nhẫn thì cần cỡ nhẫn).
const ACC_SIZE_CONFIG = {
  'Dây chuyền': { label: 'Dài dây (cm)', inputType: 'number', placeholder: 'VD: 45', hint: 'Đo chiều dài dây khi đeo — dây chuyền nam thường 45–60cm.' },
  'Choker': { label: 'Dài dây (cm)', inputType: 'number', placeholder: 'VD: 35', hint: 'Choker ôm sát cổ, thường 30–40cm.' },
  'Nhẫn': { label: 'Cỡ nhẫn (chu vi ngón, mm)', inputType: 'number', placeholder: 'VD: 54', hint: 'Quấn chỉ quanh ngón tay rồi đo bằng mm — VD: 54mm ≈ size 14.' },
  'Vòng tay': { label: 'Chu vi cổ tay (cm)', inputType: 'number', placeholder: 'VD: 17', hint: 'Đo quanh cổ tay — vòng tay thường 16–19cm.' },
  'Thắt lưng': { label: 'Dài dây lưng (cm)', inputType: 'number', placeholder: 'VD: 100', hint: 'Đo từ đầu khóa đến lỗ vừa người mặc.' },
  'Đồng hồ': { label: 'Đường kính mặt (mm)', inputType: 'number', placeholder: 'VD: 40', hint: 'Đo ngang mặt đồng hồ — nam thường 38–44mm.' },
  'Khăn': { label: 'Kích thước khăn (cm)', inputType: 'text', placeholder: 'VD: 90x90', hint: 'Ghi dài x rộng — VD: khăn vuông 90x90cm.' },
}

const HAT_TYPES      = ['Baseball cap', 'Bucket hat', 'Beanie', 'Snapback', 'Fedora', 'Mũ lưỡi trai', 'Beret', 'Mũ rộng vành', 'Mũ cói', 'Mũ phớt', 'Tóc giả', 'Khác']
const HAT_BRIMS      = ['Cong', 'Thẳng', 'Rộng', 'Hẹp']

const MATERIALS      = ['Cotton', 'Jean', 'Kaki', 'Polyester', 'Linen', 'Len', 'Silk', 'Nhung', 'Da', 'Da lộn', 'Nỉ', 'Voan', 'Nhung tăm', 'Tweed', 'Canvas', 'Lưới', 'Satin', 'Thun', 'Nylon', 'Nhựa', 'Kim loại', 'Cao su', 'Acrylic', 'Cashmere', 'Viscose', 'Tổng hợp', 'Khác']
const PATTERNS       = ['Trơn', 'Sọc', 'Caro', 'Hoa', 'Họa tiết', 'Logo', 'Chấm bi', 'Camo', 'Da báo', 'Ombre', 'Khác']
const COLORS         = ['Đen', 'Trắng', 'Xám', 'Xanh navy', 'Xanh dương', 'Xanh lá', 'Đỏ', 'Hồng', 'Vàng', 'Cam', 'Nâu', 'Be/Kem', 'Tím', 'Đỏ đô', 'Xanh rêu', 'Xanh mint', 'Xanh ngọc', 'Hồng pastel', 'Bạc', 'Vàng gold', 'Kaki', 'Xanh denim', 'Nhiều màu', 'Khác']

const SEASONS        = ['Xuân', 'Hè', 'Thu', 'Đông']
const OCCASIONS      = ['Công sở', 'Hẹn hò', 'Dạo phố', 'Thể thao', 'Đi biển', 'Tiệc tối', 'Ở nhà', 'Du lịch', 'Lễ tân', 'Khác']
const SHOE_SIZES_EU  = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46']

const STEPS = ['Thông số cơ bản', 'Thông số chi tiết']

// Style tokens dùng chung — khớp bảng màu thật của app (xem src/styles/global.css)
// thay vì className kiểu Tailwind (dự án KHÔNG cài Tailwind — các className cũ
// như "flex", "bg-gray-800", "rounded-lg"... không hề có CSS tương ứng, khiến
// toàn bộ form này render KHÔNG có style gì trên production).
const st = {
  fieldWrap: { marginBottom: 12 },
  fieldWrapLg: { marginBottom: 16 },
  row: { display: 'flex', gap: 8 },
  numberInput: { flex: 1 },
  unit: { color: 'var(--text-muted)', fontSize: 13, whiteSpace: 'nowrap' },
  otherInput: {
    width: '100%', background: 'var(--bg-elevated)', border: '1px dashed rgba(var(--accent-rgb),0.4)',
    borderRadius: 10, padding: '10px 12px', color: 'var(--text-primary)', fontSize: 14, outline: 'none',
    marginTop: 8,
  },
  suggestionBtn: {
    marginTop: 6, width: '100%', textAlign: 'left', fontSize: 12,
    background: 'rgba(var(--accent-rgb),0.12)', border: '1px solid rgba(var(--accent-rgb),0.25)',
    borderRadius: 10, padding: '6px 12px', color: 'var(--accent-light)', cursor: 'pointer',
  },
  hintText: { marginTop: 4, fontSize: 12, color: 'var(--text-muted)' },
  errorText: { color: '#F43F5E', fontSize: 12, marginTop: 4 },
  warningText: {
    color: 'var(--gold)', fontSize: 12, marginTop: 8, background: 'rgba(var(--gold-rgb),0.12)',
    padding: '8px 12px', borderRadius: 10,
  },
  requiredStar: { color: '#F43F5E' },
  chipGroup: { display: 'flex', gap: 8 },
  chip: {
    flex: 1, padding: '10px 0', borderRadius: 10, fontSize: 14, fontWeight: 600,
    border: '1px solid rgba(var(--accent-rgb),0.25)', background: 'var(--bg-elevated)', color: 'var(--text-muted)', cursor: 'pointer',
  },
  chipActive: {
    flex: 1, padding: '10px 0', borderRadius: 10, fontSize: 14, fontWeight: 600,
    border: '1px solid var(--accent)', background: 'var(--btn-primary)', color: '#fff', cursor: 'pointer',
  },
}

function SelectField({ label, value, onChange, options, required, placeholder }) {
  return (
    <div style={st.fieldWrap}>
      <label className="label">
        {label} {required && <span style={st.requiredStar}>*</span>}
      </label>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="input-field"
      >
        <option value="">{placeholder || 'Chọn...'}</option>
        {options.map(opt => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    </div>
  )
}

function NumberField({ label, value, onChange, unit = 'cm', placeholder }) {
  return (
    <div style={st.fieldWrap}>
      <label className="label">{label}</label>
      <div style={st.row}>
        <input
          type="number"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder || '0'}
          min={0}
          max={999}
          className="input-field"
          style={st.numberInput}
        />
        <span style={st.unit}>{unit}</span>
      </div>
    </div>
  )
}

function OtherInput({ value, onChange, placeholder }) {
  const [suggestion, setSuggestion] = useState(null)

  useEffect(() => {
    if (!value || value.length < 2) { setSuggestion(null); return }
    const s = getSuggestion(value)
    setSuggestion(s)
  }, [value])

  return (
    <div style={{ marginTop: 8 }}>
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder || 'Vd: boxy tee, cargo pants...'}
        style={st.otherInput}
        autoFocus
      />
      {suggestion && (
        <button
          type="button"
          onClick={() => onChange(null, suggestion.mapping)}
          style={st.suggestionBtn}
        >
          💡 Có phải bạn muốn chọn: <strong>{suggestion.text}</strong>? (nhấn để chọn)
        </button>
      )}
      {value && !suggestion && value.length > 1 && (
        <p style={st.hintText}>
          Không tìm thấy gợi ý phù hợp — sẽ lưu tên tuỳ chỉnh
        </p>
      )}
    </div>
  )
}

export default function CategoryClothingForm({ category, initialData = {}, onSave, onCancel }) {
  const [step, setStep] = useState(0)
  const [errors, setErrors] = useState({})

  const [type, setType]         = useState(initialData.type || CATEGORY_DEFAULT_TYPES[category] || '')
  const [customType, setCustomType] = useState('')
  const [appliedMapping, setAppliedMapping] = useState(null)
  const [color, setColor]       = useState(initialData.color || '')
  const [customColor, setCustomColor] = useState('')
  const [material, setMaterial] = useState(initialData.material || '')
  const [pattern, setPattern]   = useState(initialData.pattern || 'Trơn')

  const [topsFit, setTopsFit]         = useState(initialData.fit || '')
  const [topsSleeve, setTopsSleeve]   = useState('')
  const [topsBodyLen, setTopsBodyLen] = useState('')
  const [topsShoulder, setTopsShoulder] = useState('')
  const [topsShoulderCm, setTopsShoulderCm] = useState('')
  const [topsCollar, setTopsCollar]   = useState('')
  const [topsCollarOther, setTopsCollarOther] = useState('')

  const [pantsRise, setPantsRise]     = useState('')
  const [pantsInseam, setPantsInseam] = useState('')
  const [pantsTotalLen, setPantsTotalLen] = useState('')
  const [pantsFit, setPantsFit]       = useState(initialData.fit || '')
  const [pantsFitOther, setPantsFitOther] = useState('')

  const [accSub, setAccSub]           = useState(() => {
    // (v3.1.30) AI đoán được loại phụ kiện chi tiết (VD: Mặt ngôi sao) thì điền sẵn.
    const v = initialData.sub_type || ''
    const opts = ACC_SUB_BY_TYPE[initialData.type] || ACC_SUB_DEFAULT
    return opts.includes(v) ? v : ''
  })
  const [accSubOther, setAccSubOther] = useState('')
  const [accSize, setAccSize]         = useState('')
  const [accStyle, setAccStyle]       = useState('')

  const [hatSize, setHatSize]         = useState('')
  const [hatDepth, setHatDepth]       = useState('')
  const [hatBrim, setHatBrim]         = useState('')
  const [hatBrimCm, setHatBrimCm]     = useState('')

  const [footwearKind, setFootwearKind] = useState('Giày')
  const [shoeForm, setShoeForm]         = useState(FOOTWEAR_DEFAULT_SHOE_FORM)
  const [shoeName, setShoeName]         = useState('')
  const [sandalsType, setSandalsType]   = useState('')
  const [shoeSize, setShoeSize]         = useState('')

  const [dressLength, setDressLength]   = useState('')
  const [dressSleeve, setDressSleeve]   = useState('')
  // (v3.1.13) AI gợi ý sẵn mùa/dịp (season_suggestion, occasion_primary) —
  // form trước đây không hỏi nên 2 trường này luôn null khi nhập tay.
  // (v3.1.16) Mùa/dịp giờ chọn được NHIỀU giá trị (chuỗi nối dấu phẩy) nên
  // lấy toàn bộ season_suggestion[]/occasion_tags[] thay vì chỉ phần tử đầu.
  const [season, setSeason]             = useState((initialData.season_suggestion || []).join(', ') || '')
  const [occasion, setOccasion]         = useState((initialData.occasion_tags || []).join(', ') || initialData.occasion_primary || '')

  const handleCustomTypeChange = (val, mapping = null) => {
    if (mapping) {

      setAppliedMapping(mapping)
      setType(mapping.type || '')
      if (mapping.fit) {
        if (category === 'tops') setTopsFit(mapping.fit)
        if (category === 'pants') setPantsFit(mapping.fit)
        if (category === 'dresses' || category === 'outerwear') setTopsFit(mapping.fit)
      }
      setCustomType(mapping.custom_type || val)
    } else {
      setCustomType(val || '')
      setAppliedMapping(null)
    }
  }

  const validate = () => {
    const errs = {}

    const resolvedType = type || (appliedMapping?.type)
    if (!resolvedType && !customType) {
      errs.type = 'Vui lòng chọn hoặc nhập loại đồ'
    }

    if ((type === 'Khác' || pantsFit === 'Khác') && !customType) {
      errs.customType = 'Vui lòng nhập tên loại đồ'
    }

    const hasMeasurement = [
      topsBodyLen, topsShoulder, pantsRise, pantsInseam, pantsTotalLen,
      hatSize, hatDepth, hatBrimCm, accSize,
    ].some(v => v && v.trim() !== '')

    if (['tops', 'pants', 'headwear'].includes(category) && !hasMeasurement) {
      errs.measurement = 'Vui lòng nhập ít nhất 1 thông số kích thước'
    }

    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const buildMeasurements = () => {
    const base = {
      category,
      type: appliedMapping?.type || (type !== 'Khác' ? type : null),
      custom_type: customType || null,
      display_name: appliedMapping?.display_name || customType || type || null,
      color: color === 'Khác' ? customColor : color,
      material: material !== 'Khác' ? material : null,
      pattern: pattern !== 'Khác' ? pattern : null,
      season: season || null,
      occasion: occasion || null,
    }

    if (category === 'tops') {
      return {
        ...base,
        fit: appliedMapping?.fit || topsFit,
        sleeve_length: topsSleeve,
        body_length_cm: topsBodyLen ? Number(topsBodyLen) : null,
        shoulder_type: topsShoulder,
        shoulder_cm: topsShoulderCm ? Number(topsShoulderCm) : null,
        collar: topsCollar === 'Khác' ? topsCollarOther : topsCollar,
      }
    }
    if (category === 'dresses' || category === 'outerwear') {
      return {
        ...base,
        fit: appliedMapping?.fit || topsFit,
        length_cm: dressLength ? Number(dressLength) : null,
        sleeve_length: dressSleeve,
      }
    }
    if (category === 'pants') {
      return {
        ...base,
        fit: appliedMapping?.fit || (pantsFit === 'Khác' ? pantsFitOther : pantsFit),
        rise_cm: pantsRise ? Number(pantsRise) : null,
        inseam_cm: pantsInseam ? Number(pantsInseam) : null,
        total_length_cm: pantsTotalLen ? Number(pantsTotalLen) : null,
      }
    }
    if (category === 'accessories') {
      return {
        ...base,
        sub_type: accSub === 'Khác' ? (accSubOther.trim() || 'Khác') : accSub,
        size: accSize,
        style: accStyle,
      }
    }
    if (category === 'headwear') {
      return {
        ...base,
        head_circumference_cm: hatSize ? Number(hatSize) : null,
        depth_cm: hatDepth ? Number(hatDepth) : null,
        brim_type: hatBrim,
        brim_width_cm: hatBrimCm ? Number(hatBrimCm) : null,
      }
    }
    if (category === 'footwear') {

      return {
        ...base,
        type:     footwearKind,
        sub_type: footwearKind === 'Giày' ? shoeForm : sandalsType,
        name:     footwearKind === 'Giày' && shoeName ? shoeName.trim() : null,
        shoe_size_eu: shoeSize || null,
      }
    }
    return base
  }

  const handleSave = () => {
    if (!validate()) return
    onSave(buildMeasurements())
  }

  const isLastStep = step === STEPS.length - 1

  const categoryLabel = {
    tops: 'Áo', pants: 'Quần', dresses: 'Đầm/Váy', outerwear: 'Áo khoác', accessories: 'Phụ kiện', headwear: 'Mũ/Nón', footwear: 'Giày/Dép',
  }[category] || 'Đồ'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Tabs bước */}
      <div style={{ display: 'flex', borderBottom: '1px solid rgba(var(--accent-rgb),0.15)', marginBottom: 16, flexShrink: 0 }}>
        {STEPS.map((s, i) => (
          <button
            key={s}
            type="button"
            onClick={() => setStep(i)}
            style={{
              flex: 1, padding: '8px 0', fontSize: 14, fontWeight: 500, background: 'none',
              borderBottom: step === i ? '2px solid var(--accent-light)' : '2px solid transparent',
              color: step === i ? 'var(--accent-light)' : 'var(--text-muted)', cursor: 'pointer',
            }}
          >
            {s}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', paddingBottom: 16 }}>
        {step === 0 && (
          <div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
              Category: <span style={{ color: 'var(--accent-light)', fontWeight: 500 }}>{categoryLabel}</span>
            </p>

            {category === 'tops' && (
              <>
                <SelectField
                  label="Loại áo"
                  value={type}
                  onChange={v => { setType(v); if (v !== 'Khác') { setCustomType(''); setAppliedMapping(null) }}}
                  options={TOPS_TYPES}
                  required
                  placeholder="Chọn loại áo..."
                />
                {type === 'Khác' && (
                  <OtherInput
                    value={customType}
                    onChange={handleCustomTypeChange}
                    placeholder="Vd: boxy tee, áo corset, crop hoodie..."
                    category={category}
                  />
                )}
                {errors.customType && <p style={st.errorText}>{errors.customType}</p>}

                <SelectField label="Dáng áo" value={topsFit} onChange={setTopsFit} options={TOPS_FITS} />
                <SelectField label="Chiều dài tay" value={topsSleeve} onChange={setTopsSleeve} options={TOPS_SLEEVES} />
              </>
            )}

            {category === 'pants' && (
              <>
                <SelectField
                  label="Loại quần"
                  value={type}
                  onChange={v => { setType(v); if (v !== 'Khác') { setCustomType(''); setAppliedMapping(null) }}}
                  options={PANTS_TYPES}
                  required
                  placeholder="Chọn loại quần..."
                />
                {type === 'Khác' && (
                  <OtherInput
                    value={customType}
                    onChange={handleCustomTypeChange}
                    placeholder="Vd: jeans lửng, cargo pants, wide leg..."
                    category={category}
                  />
                )}
                {errors.customType && <p style={st.errorText}>{errors.customType}</p>}

                <SelectField
                  label="Dáng quần"
                  value={pantsFit}
                  onChange={v => { setPantsFit(v); if (v !== 'Khác') setPantsFitOther('') }}
                  options={PANTS_FITS}
                />
                {pantsFit === 'Khác' && (
                  <OtherInput
                    value={pantsFitOther}
                    onChange={(v) => setPantsFitOther(v || '')}
                    placeholder="Vd: Baggy, Tapered..."
                  />
                )}
              </>
            )}

            {category === 'dresses' && (
              <>
                <SelectField
                  label="Loại đầm/váy"
                  value={type}
                  onChange={v => { setType(v); if (v !== 'Khác') { setCustomType(''); setAppliedMapping(null) }}}
                  options={DRESSES_TYPES}
                  required
                  placeholder="Chọn loại đầm/váy..."
                />
                {type === 'Khác' && (
                  <OtherInput
                    value={customType}
                    onChange={handleCustomTypeChange}
                    placeholder="Vd: slip dress, đầm xòe..."
                    category={category}
                  />
                )}
                {errors.customType && <p style={st.errorText}>{errors.customType}</p>}
                <SelectField label="Dáng đầm/váy" value={topsFit} onChange={setTopsFit} options={TOPS_FITS} />
              </>
            )}

            {category === 'outerwear' && (
              <>
                <SelectField
                  label="Loại áo khoác"
                  value={type}
                  onChange={v => { setType(v); if (v !== 'Khác') { setCustomType(''); setAppliedMapping(null) }}}
                  options={OUTERWEAR_TYPES}
                  required
                  placeholder="Chọn loại áo khoác..."
                />
                {type === 'Khác' && (
                  <OtherInput
                    value={customType}
                    onChange={handleCustomTypeChange}
                    placeholder="Vd: overcoat, áo khoác dạ..."
                    category={category}
                  />
                )}
                {errors.customType && <p style={st.errorText}>{errors.customType}</p>}
                <SelectField label="Dáng áo khoác" value={topsFit} onChange={setTopsFit} options={TOPS_FITS} />
              </>
            )}

            {category === 'accessories' && (
              <SelectField
                label="Loại phụ kiện"
                value={type}
                onChange={v => { setType(v); if (v !== 'Khác') { setCustomType(''); setAppliedMapping(null) }}}
                options={ACC_TYPES}
                required
                placeholder="Chọn loại phụ kiện..."
              />
            )}
            {category === 'accessories' && type === 'Khác' && (
              <OtherInput value={customType} onChange={handleCustomTypeChange} placeholder="Vd: fanny pack, choker..." category={category} />
            )}

            {category === 'headwear' && (
              <>
                <SelectField
                  label="Loại mũ"
                  value={type}
                  onChange={v => { setType(v); if (v !== 'Khác') { setCustomType(''); setAppliedMapping(null) }}}
                  options={HAT_TYPES}
                  required
                  placeholder="Chọn loại mũ..."
                />
                {type === 'Khác' && (
                  <OtherInput value={customType} onChange={handleCustomTypeChange} placeholder="Vd: visor, trucker hat..." category={category} />
                )}
              </>
            )}

            {errors.type && <p style={st.errorText}>{errors.type}</p>}

            <SelectField label="Màu sắc" value={color} onChange={v => { setColor(v); if (v !== 'Khác') setCustomColor('') }} options={COLORS} />
            {color === 'Khác' && (
              <input
                type="text"
                value={customColor}
                onChange={e => setCustomColor(e.target.value)}
                placeholder="Mô tả màu sắc..."
                style={{ ...st.otherInput, marginBottom: 12 }}
              />
            )}

            <SelectField label="Chất liệu" value={material} onChange={setMaterial} options={MATERIALS} />

            <MultiPicker label="Mùa mặc" value={season} onChange={setSeason} options={SEASONS}
              hint="Chọn được nhiều mùa — VD: hoodie mặc Thu, Đông. Không có trong danh sách thì nhập thêm." />
            <MultiPicker label="Dịp mặc" value={occasion} onChange={setOccasion} options={OCCASIONS}
              hint="Chọn được nhiều dịp — VD: quần kaki be đi du lịch, đi tiệc đều được." />
          </div>
        )}

        {step === 1 && (
          <div>
            {category === 'tops' && (
              <>
                <NumberField label="Chiều dài thân áo" value={topsBodyLen} onChange={setTopsBodyLen} />
                <div style={st.fieldWrap}>
                  <label className="label">Rộng vai</label>
                  <div style={st.row}>
                    <select
                      value={topsShoulder}
                      onChange={e => setTopsShoulder(e.target.value)}
                      className="input-field"
                      style={{ flex: 1 }}
                    >
                      <option value="">Chọn...</option>
                      {SHOULDERS.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <input
                      type="number"
                      value={topsShoulderCm}
                      onChange={e => setTopsShoulderCm(e.target.value)}
                      placeholder="cm"
                      min={0}
                      className="input-field"
                      style={{ width: 80 }}
                    />
                  </div>
                </div>
                <SelectField
                  label="Cổ áo"
                  value={topsCollar}
                  onChange={v => { setTopsCollar(v); if (v !== 'Khác') setTopsCollarOther('') }}
                  options={TOPS_COLLARS}
                />
                {topsCollar === 'Khác' && (
                  <input
                    type="text"
                    value={topsCollarOther}
                    onChange={e => setTopsCollarOther(e.target.value)}
                    placeholder="Vd: cổ vuông, cổ thuyền..."
                    style={{ ...st.otherInput, marginBottom: 12 }}
                  />
                )}
                <SelectField label="Họa tiết" value={pattern} onChange={setPattern} options={PATTERNS} />
              </>
            )}

            {(category === 'dresses' || category === 'outerwear') && (
              <>
                <NumberField label={category === 'dresses' ? 'Độ dài váy/đầm' : 'Độ dài áo khoác'} value={dressLength} onChange={setDressLength} />
                <SelectField label="Chiều dài tay" value={dressSleeve} onChange={setDressSleeve} options={TOPS_SLEEVES} />
                <SelectField label="Họa tiết" value={pattern} onChange={setPattern} options={PATTERNS} />
              </>
            )}

            {category === 'pants' && (
              <>
                <NumberField label="Độ dài đũng quần" value={pantsRise} onChange={setPantsRise} placeholder="VD: 28" />
                <NumberField label="Độ dài ống quần" value={pantsInseam} onChange={setPantsInseam} placeholder="VD: 18" />
                <NumberField label="Tổng chiều dài quần" value={pantsTotalLen} onChange={setPantsTotalLen} placeholder="VD: 95" />
                <SelectField label="Họa tiết" value={pattern} onChange={setPattern} options={PATTERNS} />
              </>
            )}

            {category === 'accessories' && (
              <>
                <div style={st.fieldWrap}>
                  <label className="label">Loại phụ kiện <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(chọn loại chi tiết của món này)</span></label>
                  <select
                    value={(ACC_SUB_BY_TYPE[type] || ACC_SUB_DEFAULT).includes(accSub) ? accSub : ''}
                    onChange={e => { setAccSub(e.target.value); if (e.target.value !== 'Khác') setAccSubOther('') }}
                    className="input-field"
                  >
                    <option value="">Chọn...</option>
                    {(ACC_SUB_BY_TYPE[type] || ACC_SUB_DEFAULT).map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                {accSub === 'Khác' && (
                  <div style={st.fieldWrap}>
                    <label className="label">Loại khác (ghi rõ)</label>
                    <input
                      type="text"
                      value={accSubOther}
                      onChange={e => setAccSubOther(e.target.value)}
                      placeholder="VD: kẹp tóc, cài áo..."
                      className="input-field"
                    />
                  </div>
                )}
                <div style={st.fieldWrap}>
                  <label className="label">{ACC_SIZE_CONFIG[type]?.label || 'Kích cỡ'}</label>
                  <input
                    type={ACC_SIZE_CONFIG[type]?.inputType || 'text'}
                    value={accSize}
                    onChange={e => setAccSize(e.target.value)}
                    placeholder={ACC_SIZE_CONFIG[type]?.placeholder || 'Free size / một cỡ'}
                    className="input-field"
                  />
                  {ACC_SIZE_CONFIG[type]?.hint && (
                    <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{ACC_SIZE_CONFIG[type].hint}</p>
                  )}
                </div>
                <SelectField label="Phong cách" value={accStyle} onChange={setAccStyle} options={ACC_STYLES} />
              </>
            )}

            {category === 'headwear' && (
              <>
                <NumberField label="Chu vi vòng đầu" value={hatSize} onChange={setHatSize} placeholder="VD: 58" />
                {type === 'Tóc giả' && (
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '-4px 0 12px' }}>Tóc giả thường một cỡ — đo chu vi vòng đầu để chọn size vừa.</p>
                )}
                {type !== 'Tóc giả' && (
                  <NumberField label="Chiều sâu mũ" value={hatDepth} onChange={setHatDepth} placeholder="VD: 12" />
                )}
                {type !== 'Tóc giả' && (
                <div style={st.fieldWrap}>
                  <label className="label">Vành mũ</label>
                  <div style={st.row}>
                    <select
                      value={hatBrim}
                      onChange={e => setHatBrim(e.target.value)}
                      className="input-field"
                      style={{ flex: 1 }}
                    >
                      <option value="">Chọn...</option>
                      {HAT_BRIMS.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                    <input
                      type="number"
                      value={hatBrimCm}
                      onChange={e => setHatBrimCm(e.target.value)}
                      placeholder="cm"
                      min={0}
                      className="input-field"
                      style={{ width: 80 }}
                    />
                  </div>
                </div>
                )}
              </>
            )}

            {category === 'footwear' && (
              <>
                <div style={st.fieldWrapLg}>
                  <label className="label" style={{ marginBottom: 8 }}>Loại *</label>
                  <div style={st.chipGroup}>
                    {FOOTWEAR_KINDS.map(k => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => { setFootwearKind(k); setShoeForm(''); setSandalsType('') }}
                        style={footwearKind === k ? st.chipActive : st.chip}
                      >
                        {k === 'Giày' ? '👟 Giày' : '🩴 Dép'}
                      </button>
                    ))}
                  </div>
                </div>

                {footwearKind === 'Giày' ? (
                  <>
                    <div style={st.fieldWrap}>
                      <label className="label">
                        Tên giày <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(tuỳ chọn)</span>
                      </label>
                      <input
                        type="text"
                        value={shoeName}
                        onChange={e => setShoeName(e.target.value)}
                        placeholder="Vd: Nike Air Force 1, Converse Chuck Taylor..."
                        maxLength={80}
                        className="input-field"
                      />
                    </div>
                    <SelectField
                      label="Form dáng *"
                      value={shoeForm}
                      onChange={setShoeForm}
                      options={FOOTWEAR_SHOE_FORMS}
                      required
                      placeholder="Chọn form dáng..."
                    />
                    <SelectField
                      label="Cỡ giày (EU)"
                      value={shoeSize}
                      onChange={setShoeSize}
                      options={SHOE_SIZES_EU}
                      placeholder="Chọn cỡ giày..."
                    />
                    <p style={{ ...st.hintText, marginTop: -8, marginBottom: 12 }}>
                      💡 Màu, phong cách, điểm nhấn sẽ được AI xác định qua hình ảnh
                    </p>
                  </>
                ) : (
                  <>
                    <SelectField
                      label="Loại dép *"
                      value={sandalsType}
                      onChange={setSandalsType}
                      options={FOOTWEAR_SANDAL_TYPES}
                      required
                      placeholder="Chọn loại dép..."
                    />
                    <p style={{ ...st.hintText, marginTop: -8, marginBottom: 12 }}>
                      💡 Màu, phong cách, điểm nhấn sẽ được AI xác định qua hình ảnh
                    </p>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* (v3.1.15) Cảnh báo thiếu số đo đặt ngay trên footer nên thấy được ở
          cả 2 bước — trước đây nó chỉ nằm trong bước 0, bấm "Lưu thông số"
          ở bước 1 mà thiếu số đo thì không thấy gì. */}
      {errors.measurement && (
        <p style={{ ...st.warningText, padding: '0 4px 8px' }}>⚠️ {errors.measurement}</p>
      )}

      {/* Footer actions */}
      <div style={{ display: 'flex', gap: 12, paddingTop: 16, borderTop: '1px solid rgba(var(--accent-rgb),0.15)', flexShrink: 0 }}>
        <button
          type="button"
          onClick={onCancel}
          className="btn-secondary"
          style={{ flex: 1, width: 'auto' }}
        >
          Huỷ
        </button>

        {step > 0 && (
          <button
            type="button"
            onClick={() => setStep(s => s - 1)}
            className="btn-secondary"
            style={{ flex: 1, width: 'auto' }}
          >
            ← Trước
          </button>
        )}

        {!isLastStep ? (
          <button
            type="button"
            onClick={() => setStep(s => s + 1)}
            className="btn-primary"
            style={{ flex: 1, width: 'auto' }}
          >
            Tiếp →
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSave}
            className="btn-primary"
            style={{ flex: 1, width: 'auto' }}
          >
            ✓ Lưu thông số
          </button>
        )}
      </div>
    </div>
  )
}
