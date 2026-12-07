import { withAuth } from '../_lib/withAuth.js';

// logClientError — ghi lỗi phía client vào log server (Vercel runtime logs)
// để chẩn đoán lỗi mà trình duyệt người dùng gặp nhưng Muse không tái hiện
// được (vd: tách nền lỗi ở trình duyệt thật nhưng pass ở máy test).
// Chỉ log, không ghi DB, không gửi Telegram. Best-effort từ client:
// lỗi gửi log không được thì bỏ qua, không ảnh hưởng tính năng đang chạy.
const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  // (v3.1.22) withAuth đã unwrap body: dữ liệu nằm ở request.data
  // (callApi gửi {data: {...}}), KHÔNG phải request.body — bản 3.1.21
  // đọc request.body nên log ra dòng trống.
  const body = request.data || {}
  const tag = typeof body.tag === 'string' ? body.tag.slice(0, 40) : 'client'
  const name = typeof body.name === 'string' ? body.name.slice(0, 80) : ''
  const message = typeof body.message === 'string' ? body.message.slice(0, 500) : ''
  const detail = typeof body.detail === 'string' ? body.detail.slice(0, 500) : ''
  console.error(`[client-error][${tag}] uid=${uid} ${name}: ${message} ${detail}`)
  return { ok: true }
})

export default handler
