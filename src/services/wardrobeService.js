// ============================================================
// Lama Stylers — Tủ đồ bằng Supabase (THAY src/services/wardrobeService.js)
// Đặt file này vào: src/services/wardrobeService.js (ghi đè, sau khi backup).
//
// Điểm sửa so với bản cũ:
//  - getClothingItems: query Postgres.
//    Không còn cần composite index tay — index đã có trong 01_schema.sql.
//    where deleted_at is null = đúng logic cũ where('deletedAt','==',null).
//  - saveClothingItem: upload 1 LẦN duy nhất (sửa lỗi upload 2 lần cũ).
//    Phase 1 giữ Cloudinary (giống cũ, qua getCloudinarySignature).
//    Phase 2 (tùy chọn) dùng uploadClothingImageSupabase() ở dưới.
//  - Sau khi lưu, đọc lại từ server 1 lần để xác nhận, rồi mới hiện
//    "Đã lưu". Không còn cache trong bộ nhớ 2 phút làm list cũ.
//  - pending_uploads: ghi vào bảng Postgres, cron dọn như cũ.
// ============================================================
import { supabase } from './supabase'
import { trackUploadItem, trackFirstUpload } from './analyticsService'
import { callApi } from './callApi'
import { getGeminiApiKey } from './apiKeyService'
import { getColorString } from './colorUtils'
export { getColorString } from './colorUtils'

// resizeImage: giữ nguyên logic nén ảnh client.
export const resizeImage = (file, maxDim = 1200, maxSizeBytes = 900_000) => {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      let { width, height } = img
      if (width <= maxDim && height <= maxDim && file.size <= maxSizeBytes) return resolve(file)
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height)
        width = Math.round(width * scale)
        height = Math.round(height * scale)
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d').drawImage(img, 0, 0, width, height)
      const QUALITY_STEPS = [0.85, 0.72, 0.58, 0.42]
      let stepIdx = 0
      const tryStep = () => {
        const q = QUALITY_STEPS[stepIdx] ?? 0.42
        canvas.toBlob((blob) => {
          if (!blob) return reject(new Error('Canvas toBlob failed'))
          if (blob.size <= maxSizeBytes || stepIdx >= QUALITY_STEPS.length - 1) {
            return resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }))
          }
          stepIdx++
          tryStep()
        }, 'image/jpeg', q)
      }
      tryStep()
    }
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Không thể đọc file ảnh')) }
    img.src = objectUrl
  })
}

export const CLOTHING_TYPES = ['Áo thun', 'Áo sơ mi', 'Áo khoác', 'Áo lót', 'Áo dài', 'Quần', 'Chân váy', 'Váy']
export const FOOTWEAR_KINDS = ['Giày', 'Dép']
export const FOOTWEAR_SHOE_FORMS = ['Sneaker', 'Oxford/Derby', 'Loafer', 'Boot', 'Heel/Cao gót', 'Slip-on', 'Mule', 'Sandal gót', 'Khác']
export const FOOTWEAR_SANDAL_TYPES = ['Dép tông', 'Dép crocs', 'Dép quai hậu', 'Dép lê', 'Dép sandal', 'Dép bệt', 'Khác']
export const SEASONS = ['Xuân', 'Hè', 'Thu', 'Đông']
export const OCCASIONS = ['Công sở', 'Hẹn hò', 'Dạo phố', 'Thể thao', 'Đi biển', 'Tiệc tối', 'Ở nhà', 'Du lịch', 'Lễ tân', 'Khác']
export const analyzeClothingImage = async (base64) => {
  const userApiKey = getGeminiApiKey() || undefined
  return callApi('analyzeClothing', { imageBase64: base64, userApiKey })
}

// (v3.1.27) "Phân tích sâu" — chỉ Premium: gợi ý outfit từ chính tủ đồ.
// Server đọc tủ đồ phía server nên client chỉ cần gửi ảnh + kết quả phân
// tích cơ bản (để prompt chính xác hơn). Free gọi → server trả 403.
export const analyzeDeepImage = async (base64, analysis) => {
  return callApi('analyzeDeep', { imageBase64: base64, analysis: analysis || undefined })
}

// (v3.1.31) Phân tích sâu cho món đồ ĐÃ lưu: gửi URL ảnh, server tự tải
// (tránh CORS phía trình duyệt) — dùng trong khung chi tiết tủ đồ.
export const analyzeDeepItem = async (imageUrl, analysis) => {
  return callApi('analyzeDeep', { imageUrl, analysis: analysis || undefined })
}

export const getDeletedItems = async (userId) => {
  const { data, error } = await supabase
    .from('clothing_items')
    .select('*')
    .eq('user_id', userId)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
  if (error) throw error
  return data || []
}

export const restoreClothingItem = async (itemId) => {
  const { error } = await supabase
    .from('clothing_items')
    .update({ deleted_at: null, expires_at: null })
    .eq('id', itemId)
  if (error) throw error
}

export const getClothingItems = async (uid) => {
  const { data, error } = await supabase
    .from('clothing_items')
    .select('*')
    .eq('user_id', uid)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  // color luôn là string (giữ logic phẳng hóa cũ).
  // (v3.1.13) Map snake_case (DB) → camelCase (UI): trước đây hàm này trả
  // nguyên `...d` nên `item.imageUrl` là undefined → mọi ảnh tủ đồ vỡ sau
  // mỗi lần tải lại (card đọc item.imageUrl). Fallback `?? d.imageUrl` giữ
  // tương thích với bản cache offline cũ đã lưu dạng camelCase.
  return (data || []).map((d) => ({
    ...d,
    imageUrl: d.image_url ?? d.imageUrl ?? null,
    imagePublicId: d.image_public_id ?? d.imagePublicId ?? null,
    storagePath: d.storage_path ?? d.storagePath ?? null,
    displayName: d.display_name ?? d.displayName ?? null,
    customType: d.custom_type ?? d.customType ?? null,
    analysisType: d.analysis_type ?? d.analysisType ?? null,
    enhancedMetadata: d.enhanced_metadata ?? d.enhancedMetadata ?? null,
    createdAt: d.created_at ?? d.createdAt ?? null,
    color: getColorString(d.color),
  }))
}

// --- Phase 1: giữ Cloudinary, upload 1 lần ---
export const uploadClothingImage = async (uid, file) => {
  const sig = await callApi('getCloudinarySignature', { kind: 'clothing' })
  if (sig.maxBytes && file.size > sig.maxBytes) {
    throw new Error(
      `Ảnh quá lớn (${(file.size / 1024 / 1024).toFixed(1)}MB). ` +
      `Kích thước tối đa là ${(sig.maxBytes / 1024 / 1024).toFixed(0)}MB.`
    )
  }
  const formData = new FormData()
  formData.append('file', file)
  formData.append('api_key', sig.apiKey)
  formData.append('timestamp', String(sig.timestamp))
  formData.append('signature', sig.signature)
  formData.append('folder', sig.folder)
  if (sig.publicId) formData.append('public_id', sig.publicId)
  if (sig.overwrite) formData.append('overwrite', 'true')

  const uploadRes = await fetch(
    `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`,
    { method: 'POST', body: formData }
  )
  if (!uploadRes.ok) {
    const err = await uploadRes.json().catch(() => ({}))
    throw new Error(err?.error?.message || 'Upload ảnh thất bại')
  }
  const uploaded = await uploadRes.json()
  return { imageUrl: uploaded.secure_url, imagePublicId: uploaded.public_id }
}

// --- Phase 2 (tùy chọn): upload lên Supabase Storage, bỏ Cloudinary ---
// Cần chạy 03_storage.sql trước. Path: <uid>/clothing/<uuid>.jpg
// Trả về public URL (bucket private → dùng signed URL, xem README).
export const uploadClothingImageSupabase = async (uid, file) => {
  const ext = file.name.split('.').pop() || 'jpg'
  const path = `${uid}/clothing/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage
    .from('clothing-images')
    .upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  const { data } = await supabase.storage
    .from('clothing-images')
    .createSignedUrl(path, 60 * 60 * 24 * 365) // 1 năm, đủ cho ảnh tủ đồ
  return { imageUrl: data?.signedUrl || '', storagePath: path, imagePublicId: null }
}

export const saveClothingItem = async (uid, itemData, imageFile) => {
  // Upload 1 lần, lấy URL rồi mới ghi DB. Nếu ghi DB lỗi thì ảnh
  // còn nằm trong pending_uploads để cron dọn (giống cũ).
  const { imageUrl, imagePublicId, storagePath } = await uploadClothingImage(uid, imageFile)

  const { error: pendingError } = await supabase.from('pending_uploads').insert({
    id: imagePublicId || storagePath,
    user_id: uid,
    public_id: imagePublicId,
    image_url: imageUrl,
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  })
  if (pendingError) console.warn('pending_uploads write failed:', pendingError.message)

  const { data, error } = await supabase
    .from('clothing_items')
    .insert({
      user_id: uid,
      image_url: imageUrl,
      image_public_id: imagePublicId,
      storage_path: storagePath || null,
      type: itemData.type || null,
      category: itemData.category || null,
      display_name: itemData.display_name || itemData.type || null,
      custom_type: itemData.custom_type || null,
      color: typeof itemData.color === 'string' ? itemData.color : getColorString(itemData.color),
      season: itemData.season || null,
      occasion: itemData.occasion || null,
      analysis_type: itemData.analysisType || 'manual',
      enhanced_metadata: itemData.enhancedMetadata || null,
      measurements: itemData.measurements || null,
    })
    .select()
    .single()

  if (error) throw error

  // RAG hybrid: tạo embedding cho món vừa lưu để Hạ Vy tìm được bằng ngữ
  // nghĩa. Fire-and-forget — lỗi embed không được chặn việc lưu đồ
  // (món vẫn dùng được qua keyword fallback; backfill sau cũng được).
  void callApi('backfillEmbeddings', { itemIds: [data.id] }, { timeout: 60_000, retry: false })
    .catch(() => {})

  // Xóa pending khi đã lưu xong. Đọc lại từ server để xác nhận.
  await supabase.from('pending_uploads').delete().eq('id', imagePublicId || storagePath)
  const items = await getClothingItems(uid)
  if (items.length === 1) trackFirstUpload(itemData.type)
  else trackUploadItem(itemData.type)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('lama:missionsChanged'))

  return { id: data.id, imageUrl, imagePublicId, ...itemData }
}

export const deleteClothingItem = async (itemId) => {
  // Soft-delete qua API Vercel deleteClothing (service_role),
  // giống bản cũ: set deleted_at + expires_at 30 ngày, cron dọn ảnh sau.
  return callApi('deleteClothing', { itemId })
}

export const updateClothingItem = async (itemId, patch) => {
  const { data, error } = await supabase
    .from('clothing_items')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', itemId)
    .select()
    .single()
  if (error) throw error
  return data
}
