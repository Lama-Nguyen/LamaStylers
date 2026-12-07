// withAuth (Supabase): withAuth(handler) nhận request { auth, data },
// trả JSON, map HttpsError → HTTP status. Xác thực bằng Supabase JWT
// (supabaseAnon.auth.getUser), không tự decode token ở server.

import { supabaseAnon, supabaseAdmin } from './supabaseAdmin.js';
import { logAPIError } from './logger.js';
import { ALLOWED_ORIGINS, SECURITY_HEADERS } from './constants.js';
import { sanitizeObject } from './inputSanitizer.js';





class HttpsError extends Error {
  code: any
  constructor(code: any, message: any) {
    super(message)
    this.name = 'HttpsError'
    this.code = code
  }
}

const CODE_TO_STATUS = {
  'invalid-argument': 400,
  'unauthenticated': 401,
  'permission-denied': 403,
  'not-found': 404,
  'already-exists': 409,
  'resource-exhausted': 429,
  'failed-precondition': 400,
  'internal': 500,
  'unavailable': 503,
  'deadline-exceeded': 504,
}

function withAuth(handler: any, { requireAuth= true }: any = {}) {
  return async (req: any, res: any) => {
    const requestOrigin = req.headers.origin || ''
    const isAllowed = ALLOWED_ORIGINS.some((o: any) => requestOrigin === o)
    const corsOrigin = isAllowed ? requestOrigin : (ALLOWED_ORIGINS[0] || '')
    res.setHeader('Access-Control-Allow-Origin', corsOrigin)
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(key, value)
    }
    if (req.method === 'OPTIONS') return res.status(204).end()
    if (req.method !== 'POST') {
      return res.status(405).json({ error: { code: 'invalid-argument', message: 'Method không được hỗ trợ, chỉ nhận POST' } })
    }

    // (v3.1.29) Xác thực tuỳ chọn: handler public (requireAuth: false) như
    // communityFeed trước đây KHÔNG BAO GIỜ verify token nên request.auth
    // luôn null — tab "Đã lưu" luôn 401 và trạng thái thích/lưu của user
    // không bao giờ hiện trong feed. Giờ: có token thì verify best-effort
    // (token hỏng → coi như khách vãng lai, không 401); requireAuth=true
    // vẫn 401 khi thiếu/không verify được token như cũ.
    let auth = null
    const authHeader = req.headers.authorization || ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
    if (token) {
      try {
        // Verify Supabase JWT: gọi Auth server, không tự decode ở client.
        // Token hết hạn / user đã xóa / đã revoke đều bị từ chối ở đây.
        const verifier = supabaseAnon || supabaseAdmin
        const { data, error } = await verifier.auth.getUser(token)
        if (!error && data?.user) auth = { uid: data.user.id, user: data.user, token: data.user }
        else if (requireAuth) throw new Error(error?.message || 'invalid token')
      } catch (e: any) {
        if (requireAuth) {
          console.error('verify Supabase token thất bại:', e.message)
          return res.status(401).json({ error: { code: 'unauthenticated', message: 'Token không hợp lệ hoặc đã hết hạn, vui lòng đăng nhập lại' } })
        }
        // requireAuth=false: token hỏng → coi như khách vãng lai.
      }
    } else if (requireAuth) {
      return res.status(401).json({ error: { code: 'unauthenticated', message: 'Cần đăng nhập' } })
    }

    const _body = req.body || {}
    const request = { auth, data: sanitizeObject(_body.data ?? _body) }
    const endpoint = (req.url || '').split('/').filter(Boolean).pop() || 'unknown'

    try {
      const result = await handler(request)
      return res.status(200).json(result)
    } catch (e: any) {
      if (e instanceof HttpsError) {
        const status = (CODE_TO_STATUS as any)[e.code] || 500
        if (status >= 500) logAPIError(endpoint, status, e, auth?.uid)
        return res.status(status).json({ error: { code: e.code, message: e.message } })
      }
      logAPIError(endpoint, 500, e, auth?.uid, { stack: e.stack })
      return res.status(500).json({ error: { code: 'internal', message: 'Đã có lỗi xảy ra, vui lòng thử lại sau.' } })
    }
  }
}

export { withAuth, HttpsError, supabaseAdmin as supabase, supabaseAdmin };
