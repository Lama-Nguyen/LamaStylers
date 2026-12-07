import { createCloudinarySignature } from '../_lib/cloudinarySignature.js';
import { withAuth, HttpsError } from '../_lib/withAuth.js';

const vercelHandler = withAuth(async (request: any) => {
  const uid = request.auth.uid
  const { kind } = request.data

  if (!kind || (kind !== 'clothing' && kind !== 'avatar')) {
    throw new HttpsError('invalid-argument', 'kind phải là "clothing" hoặc "avatar"')
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME
  const apiKey = process.env.CLOUDINARY_API_KEY
  const apiSecret = process.env.CLOUDINARY_API_SECRET

  if (!cloudName || !apiKey || !apiSecret) {
    throw new HttpsError(
      'internal',
      'Thiếu cấu hình Cloudinary (cloud_name, api_key, api_secret)'
    )
  }

  const timestamp = Math.floor(Date.now() / 1000)

  let folder, publicId, overwrite
  if (kind === 'avatar') {

    folder = 'avatars'
    publicId = uid
    overwrite = true
  } else {

    folder = `lama_stylers/${uid}/clothing`
    publicId = null
    overwrite = false
  }

  // Giới hạn phía client giúp tránh chọn nhầm ảnh quá lớn; Cloudinary Upload API
  // không có tham số `max_bytes`, nên không được đưa nó vào payload chữ ký.
  const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

  // Chỉ ký các tham số Upload API hợp lệ sẽ được gửi trong request.
  const paramMap: any = { folder, timestamp: String(timestamp) }
  if (publicId)  paramMap.public_id = publicId
  if (overwrite) paramMap.overwrite  = 'true'

  const signature = createCloudinarySignature(paramMap, apiSecret)

  return {
    signature,
    timestamp,
    apiKey,
    cloudName,
    folder,
    publicId: publicId || undefined,
    overwrite: overwrite || undefined,
    maxBytes: MAX_UPLOAD_BYTES,
    // resource_type KHÔNG đưa vào chữ ký (Cloudinary's resource_type là 1
    // phần của URL endpoint upload, không phải param ký) — client phải tự
    // gọi đúng endpoint /image/upload (không phải /video/upload hay
    // /raw/upload). Trả về đây để client dùng đúng URL, tài liệu hoá rõ
    // ràng thay vì client phải tự biết ngầm định.
    resourceType: 'image',
  }
})


export default vercelHandler
