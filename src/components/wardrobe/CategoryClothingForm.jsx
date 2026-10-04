import { useState, useEffect } from 'react'
import { getSuggestion, CATEGORY_DEFAULT_TYPES, FOOTWEAR_DEFAULT_SHOE_FORM } from '../../lib/typeMapping'
import { FOOTWEAR_KINDS, FOOTWEAR_SHOE_FORMS, FOOTWEAR_SANDAL_TYPES } from '../../services/wardrobeService'

const TOPS_TYPES     = ['T-shirt', 'Polo', 'Sơ mi', 'Hoodie', 'Sweater', 'Blazer', 'Áo khoác', 'Cardigan', 'Tank top', 'Croptop', 'Khác']
const TOPS_FITS      = ['Ôm body', 'Regular', 'Oversized', 'Boxy', 'Cropped']
const TOPS_SLEEVES   = ['Tay ngắn', 'Tay dài', 'Tay lửng', 'Sát nách']
const TOPS_COLLARS   = ['Tròn', 'Cổ bẻ', 'Cổ trụ', 'Cổ lọ', 'V-neck', 'Khác']
const SHOULDERS      = ['Regular', 'Drop shoulder']

const PANTS_TYPES    = ['Short', 'Jeans', 'Baggy Jeans', 'Kaki', 'Jogger', 'Tây', 'Khác']
const PANTS_FITS     = ['Ôm', 'Regular', 'Rộng', 'Khác']

const ACC_TYPES      = ['Dây chuyền', 'Vòng tay', 'Nhẫn', 'Đồng hồ', 'Kính mát', 'Kính gọng', 'Thắt lưng', 'Túi xách', 'Balo', 'Khăn', 'Khác']
const ACC_STYLES     = ['Casual', 'Formal', 'Streetwear', 'Vintage', 'Minimalist', 'Khác']

const HAT_TYPES      = ['Baseball cap', 'Bucket hat', 'Beanie', 'Snapback', 'Fedora', 'Mũ lưỡi trai', 'Beret', 'Khác']
const HAT_BRIMS      = ['Cong', 'Thẳng', 'Rộng', 'Hẹp']

const MATERIALS      = ['Cotton', 'Jean', 'Kaki', 'Polyester', 'Linen', 'Len', 'Silk', 'Nhung', 'Khác']
const PATTERNS       = ['Trơn', 'Sọc', 'Caro', 'Hoa', 'Họa tiết', 'Logo', 'Khác']
const COLORS         = ['Đen', 'Trắng', 'Xám', 'Xanh navy', 'Xanh dương', 'Xanh lá', 'Đỏ', 'Hồng', 'Vàng', 'Cam', 'Nâu', 'Be/Kem', 'Tím', 'Khác']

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
  unit: { color: '#6B7280', fontSize: 13, whiteSpace: 'nowrap' },
  otherInput: {
    width: '100%', background: '#241A3D', border: '1px dashed rgba(139,92,246,0.4)',
    borderRadius: 10, padding: '10px 12px', color: '#F8F5FF', fontSize: 14, outline: 'none',
    marginTop: 8,
  },
  suggestionBtn: {
    marginTop: 6, width: '100%', textAlign: 'left', fontSize: 12,
    background: 'rgba(139,92,246,0.12)', border: '1px solid rgba(139,92,246,0.25)',
    borderRadius: 10, padding: '6px 12px', color: '#C4B5FD', cursor: 'pointer',
  },
  hintText: { marginTop: 4, fontSize: 12, color: '#6B7280' },
  errorText: { color: '#F43F5E', fontSize: 12, marginTop: 4 },
  warningText: {
    color: '#F59E0B', fontSize: 12, marginTop: 8, background: 'rgba(245,158,11,0.12)',
    padding: '8px 12px', borderRadius: 10,
  },
  requiredStar: { color: '#F43F5E' },
  chipGroup: { display: 'flex', gap: 8 },
  chip: {
    flex: 1, padding: '10px 0', borderRadius: 10, fontSize: 14, fontWeight: 600,
    border: '1px solid rgba(139,92,246,0.25)', background: '#241A3D', color: '#A598C7', cursor: 'pointer',
  },
  chipActive: {
    flex: 1, padding: '10px 0', borderRadius: 10, fontSize: 14, fontWeight: 600,
    border: '1px solid #8B5CF6', background: '#7C3AED', color: '#fff', cursor: 'pointer',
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

function OtherInput({ value, onChange, placeholder, category }) {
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

  const [accSub, setAccSub]           = useState('')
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

  const handleCustomTypeChange = (val, mapping = null) => {
    if (mapping) {

      setAppliedMapping(mapping)
      setType(mapping.type || '')
      if (mapping.fit) {
        if (category === 'tops') setTopsFit(mapping.fit)
        if (category === 'pants') setPantsFit(mapping.fit)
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
        sub_type: accSub,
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
    tops: 'Áo', pants: 'Quần', accessories: 'Phụ kiện', headwear: 'Mũ/Nón', footwear: 'Giày/Dép',
  }[category] || 'Đồ'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Tabs bước */}
      <div style={{ display: 'flex', borderBottom: '1px solid rgba(139,92,246,0.15)', marginBottom: 16, flexShrink: 0 }}>
        {STEPS.map((s, i) => (
          <button
            key={s}
            type="button"
            onClick={() => setStep(i)}
            style={{
              flex: 1, padding: '8px 0', fontSize: 14, fontWeight: 500, background: 'none',
              borderBottom: step === i ? '2px solid #A78BFA' : '2px solid transparent',
              color: step === i ? '#A78BFA' : '#A598C7', cursor: 'pointer',
            }}
          >
            {s}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', paddingBottom: 16 }}>
        {step === 0 && (
          <div>
            <p style={{ fontSize: 12, color: '#A598C7', marginBottom: 12 }}>
              Category: <span style={{ color: '#A78BFA', fontWeight: 500 }}>{categoryLabel}</span>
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

            {errors.measurement && (
              <p style={st.warningText}>⚠️ {errors.measurement}</p>
            )}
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

            {category === 'pants' && (
              <>
                <NumberField label="Độ dài đũng quần" value={pantsRise} onChange={setPantsRise} placeholder="28" />
                <NumberField label="Độ dài ống quần" value={pantsInseam} onChange={setPantsInseam} placeholder="18" />
                <NumberField label="Tổng chiều dài quần" value={pantsTotalLen} onChange={setPantsTotalLen} placeholder="95" />
                <SelectField label="Họa tiết" value={pattern} onChange={setPattern} options={PATTERNS} />
              </>
            )}

            {category === 'accessories' && (
              <>
                <div style={st.fieldWrap}>
                  <label className="label">Phân loại phụ</label>
                  <input
                    type="text"
                    value={accSub}
                    onChange={e => setAccSub(e.target.value)}
                    placeholder={type === 'Dây chuyền' ? 'Vd: dài dây 45cm, mặt dây...' : 'Chi tiết thêm...'}
                    className="input-field"
                  />
                </div>
                <div style={st.fieldWrap}>
                  <label className="label">Kích cỡ</label>
                  <input
                    type="text"
                    value={accSize}
                    onChange={e => setAccSize(e.target.value)}
                    placeholder="Vd: Free size, S/M/L, số cm..."
                    className="input-field"
                  />
                </div>
                <SelectField label="Phong cách" value={accStyle} onChange={setAccStyle} options={ACC_STYLES} />
              </>
            )}

            {category === 'headwear' && (
              <>
                <NumberField label="Chu vi vòng đầu" value={hatSize} onChange={setHatSize} placeholder="58" />
                <NumberField label="Chiều sâu mũ" value={hatDepth} onChange={setHatDepth} placeholder="12" />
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
                        Tên giày <span style={{ color: '#6B7280', fontWeight: 400 }}>(tuỳ chọn)</span>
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

      {/* Footer actions */}
      <div style={{ display: 'flex', gap: 12, paddingTop: 16, borderTop: '1px solid rgba(139,92,246,0.15)', flexShrink: 0 }}>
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
