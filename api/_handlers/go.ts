import { resolveRedirect } from '../_lib/affiliateCore.js';

/**
 * go — /api/go?market=shopee&q=quần+tây  →  302 sang link affiliate của chủ app.
 * Template nằm trong env (AFFILIATE_SHOPEE_TEMPLATE / AFFILIATE_LAZADA_TEMPLATE, dạng
 * https://...{query}...). Đổi sàn/đối tác chỉ cần sửa env. Host đích luôn trùng host
 * của template nên không thể bị lợi dụng làm open-redirect.
 */

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).end()
  }
  const url = new URL(req.url || '/', 'http://localhost')
  const market = url.searchParams.get('market') || undefined
  const q = url.searchParams.get('q') || undefined
  const redirectUrl = resolveRedirect(market, q)
  res.setHeader('Location', redirectUrl || '/')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  return res.status(302).end()
}
