// clearSiteData — trả header Clear-Site-Data để trình duyệt tự xoá dữ
// liệu của origin này khỏi máy người dùng.
//
// Vì sao cần endpoint riêng: model tách nền (~53MB) nằm trong HTTP cache
// của trình duyệt — JavaScript KHÔNG xoá trực tiếp được HTTP cache. Cách
// duy nhất là server trả header `Clear-Site-Data` trên một response mà
// trình duyệt nhận (kể cả response của fetch/XHR cùng origin).
//
// Handler PLAIN (không dùng withAuth) vì withAuth không cho handler chạm
// vào `res` để set header — nên tự verify token Supabase ở đây, giống hệt
// logic trong withAuth.ts.
//
// POST /api/clearSiteData  { data: { scope: 'cache' | 'all' } }
//  - scope 'cache' (mặc định): Clear-Site-Data: "cache" — chỉ xoá HTTP
//    cache + Cache Storage. Dùng khi lâu không dùng app (giữ đăng nhập).
//  - scope 'all': Clear-Site-Data: "cache", "storage" — xoá thêm
//    localStorage/IndexedDB. Dùng khi xoá tài khoản.
// Trả { ok, scope }. Không bao giờ throw ra ngoài (lỗi auth → 401).

import { supabaseAnon, supabaseAdmin } from '../_lib/supabaseAdmin.js';

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: { code: 'invalid-argument', message: 'Method không được hỗ trợ, chỉ nhận POST' } })
  }

  const authHeader = req.headers.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
  if (!token) {
    return res.status(401).json({ error: { code: 'unauthenticated', message: 'Cần đăng nhập' } })
  }
  try {
    const verifier = supabaseAnon || supabaseAdmin
    const { data, error } = await verifier.auth.getUser(token)
    if (error || !data?.user) throw new Error(error?.message || 'invalid token')
  } catch (e: any) {
    return res.status(401).json({ error: { code: 'unauthenticated', message: 'Token không hợp lệ hoặc đã hết hạn, vui lòng đăng nhập lại' } })
  }

  const body = req.body || {}
  const scope = body.data?.scope === 'all' ? 'all' : 'cache'
  // "cache" xoá HTTP cache + Cache Storage; "storage" xoá thêm
  // localStorage / IndexedDB / service worker registrations.
  const headerValue = scope === 'all' ? '"cache", "storage"' : '"cache"'
  res.setHeader('Clear-Site-Data', headerValue)
  return res.status(200).json({ ok: true, scope })
}
