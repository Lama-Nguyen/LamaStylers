'use strict'

const crypto = require('crypto')
const { withAuth, HttpsError } = require('./lib/withAuth')

const vercelHandler = withAuth(async (request) => {
  const uid = request.auth.uid
  const { kind, itemId } = request.data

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

  // Giới hạn kích thước + loại file — TRƯỚC đây không có, nên chữ ký chỉ
  // ràng buộc folder/public_id/overwrite, không giới hạn gì về kích thước
  // hay loại file. Client (hoặc ai đó có token hợp lệ) có thể tự thêm
  // resource_type: 'video'/'raw' hoặc file dung lượng bất kỳ khi gọi upload
  // thật lên Cloudinary — chữ ký vẫn khớp vì các param đó không nằm trong
  // stringToSign. Ảnh trang phục chụp điện thoại hiện đại hiếm khi vượt
  // 10MB dù không nén — đủ rộng rãi cho ảnh chất lượng cao, đủ chặt để
  // ngăn lạm dụng free-tier storage/bandwidth.
  const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

  // Chuẩn Cloudinary: sort params theo key alphabet, nối key=value&..., rồi sha1(string + apiSecret)
  const paramMap = { folder, timestamp: String(timestamp), max_bytes: String(MAX_UPLOAD_BYTES) }
  if (publicId)  paramMap.public_id = publicId
  if (overwrite) paramMap.overwrite  = 'true'

  const stringToSign = Object.keys(paramMap)
    .sort()
    .map(k => `${k}=${paramMap[k]}`)
    .join('&')

  const signature = crypto
    .createHash('sha1')
    .update(stringToSign + apiSecret)
    .digest('hex')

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

const { toNetlifyHandler } = require('./lib/netlifyAdapter')
exports.handler = toNetlifyHandler(vercelHandler)
