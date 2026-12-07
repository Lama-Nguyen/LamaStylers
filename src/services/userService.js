// ============================================================
// Lama Stylers — Hồ sơ user bằng Supabase (THAY src/services/userService.js)
// Field names đổi từ camelCase sang snake_case (Postgres):
//   bodyMeasurements → body_measurements, avatarUrl → avatar_url,
//   avatarPublicId → avatar_public_id, updatedAt → updated_at
// UI đọc profile.is_premium / profile.credits / profile.body_measurements
// (xem useAuth.supabase.jsx) — nhớ đổi các chỗ đọc profile cũ trong
// SettingsPage / StyleAnalysisPage theo bảng map ở README.md.
// ============================================================
import { supabase } from './supabase'
import { callApi } from './callApi'

const ALLOWED_MEASUREMENT_FIELDS = [
  'height', 'weight',
  'chest', 'waist', 'hips',
  'shoulder', 'inseam', 'neck',
  'thigh', 'sleeve',
]

export const saveBodyMeasurements = async (uid, measurements) => {
  const RANGE = {
    height: [50, 250], weight: [10, 300],
    chest: [40, 200], waist: [30, 200], hips: [40, 200],
    shoulder: [20, 80], inseam: [40, 120], neck: [20, 80],
    thigh: [20, 120], sleeve: [40, 100],
  }
  const safeData = {}
  for (const key of ALLOWED_MEASUREMENT_FIELDS) {
    if (measurements[key] === undefined) continue
    const val = Number(measurements[key])
    if (isNaN(val) || !isFinite(val)) continue
    const [min, max] = RANGE[key] || [0, 9999]
    if (val < min || val > max) throw new Error(`Giá trị ${key} không hợp lệ (phải từ ${min} đến ${max})`)
    safeData[key] = val
  }
  if (Object.keys(safeData).length === 0) throw new Error('Không có dữ liệu đo lường hợp lệ để lưu')

  const { error } = await supabase
    .from('profiles')
    .update({ body_measurements: safeData })
    .eq('id', uid)
  if (error) throw error
}

export const saveGender = async (uid, gender) => {
  if (!['male', 'female', 'other'].includes(gender)) throw new Error('Giá trị giới tính không hợp lệ')
  const { error } = await supabase.from('profiles').update({ gender }).eq('id', uid)
  if (error) throw error
}

export const hasBodyMeasurements = (profile) => {
  const m = profile?.body_measurements
  if (!m || typeof m !== 'object') return false
  return ['height', 'weight', 'chest', 'waist', 'hips'].some(
    (k) => typeof m[k] === 'number' && m[k] > 0
  )
}

// (v3.1.16) Đổi tên hiển thị — user tự sửa tên mình trong Cài đặt.
// profiles.name KHÔNG nằm trong danh sách field server-owned mà trigger
// block_server_owned_profile_fields chặn, và RLS "profiles update own" cho
// phép user tự update dòng của mình nên gọi trực tiếp từ client được.
export const updateDisplayName = async (uid, name) => {
  // (v3.1.29) Gộp khoảng trắng thừa để tên lưu luôn sạch.
  const clean = String(name || '').trim().replace(/\s+/g, ' ')
  if (clean.length < 2) throw new Error('Tên hiển thị cần ít nhất 2 ký tự')
  if (clean.length > 50) throw new Error('Tên hiển thị tối đa 50 ký tự')
  const { error } = await supabase.from('profiles').update({ name: clean }).eq('id', uid)
  if (error) throw error
  // Đồng bộ cả auth metadata để lần tạo profile sau (hoặc đăng nhập Google)
  // không ghi đè tên cũ — best-effort, lỗi thì bỏ qua vì profiles đã lưu xong.
  try {
    await supabase.auth.updateUser({ data: { name: clean } })
  } catch {
    // Bỏ qua — tên trong profiles mới là nguồn hiển thị của app.
  }
  return clean
}

export const updateAvatar = async (uid, file) => {
  if (!file || !(file instanceof File || file instanceof Blob)) throw new Error('Vui lòng chọn ảnh trước')
  if (file.size > 5 * 1024 * 1024) throw new Error('Ảnh quá lớn, vui lòng chọn ảnh dưới 5MB')
  if (!file.type?.startsWith('image/')) throw new Error('Vui lòng chọn file ảnh (jpg, png...)')

  // Phase 1: giữ Cloudinary như cũ.
  const sig = await callApi('getCloudinarySignature', { kind: 'avatar' })
  if (sig.maxBytes && file.size > sig.maxBytes) {
    throw new Error(`Ảnh quá lớn (${(file.size / 1024 / 1024).toFixed(1)}MB). Kích thước tối đa là ${(sig.maxBytes / 1024 / 1024).toFixed(0)}MB.`)
  }
  const formData = new FormData()
  formData.append('file', file)
  formData.append('api_key', sig.apiKey)
  formData.append('timestamp', String(sig.timestamp))
  formData.append('signature', sig.signature)
  formData.append('folder', sig.folder)
  if (sig.publicId) formData.append('public_id', sig.publicId)
  if (sig.overwrite) formData.append('overwrite', 'true')

  const uploadRes = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, { method: 'POST', body: formData })
  if (!uploadRes.ok) {
    const err = await uploadRes.json().catch(() => ({}))
    throw new Error(err?.error?.message || 'Upload ảnh lên Cloudinary thất bại')
  }
  const uploaded = await uploadRes.json()

  const { error } = await supabase.from('profiles').update({
    avatar_url: uploaded.secure_url,
    avatar_public_id: uploaded.public_id,
  }).eq('id', uid)
  if (error) throw error
  return uploaded.secure_url
}
