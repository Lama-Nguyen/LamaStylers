// http.ts — helper request/response native cho Vercel Functions.
// Context chỉ gồm những gì Vercel req thực sự có: method, headers (lowercase),
// query (URLSearchParams), bodyText (utf8) và rawBody (Buffer, cho webhook cần verify HMAC).
// Kết quả trả về nội bộ dùng { statusCode, headers, body } — quy ước nội bộ của project.

export interface VercelCtx {
  method: string
  headers: Record<string, string>
  query: Record<string, string>
  bodyText: string
  rawBody: Buffer | null
  clientIp: string
}

export async function readRawBody(req: any): Promise<Buffer> {
  if (req.body !== undefined && req.body !== null && typeof req.body !== 'string') {
    return Buffer.from(JSON.stringify(req.body))
  }
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8')
  const chunks: any[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks)
}

export function parseVercelRequest(req: any, rawBody: Buffer | null = null): VercelCtx {
  const url = new URL(req.url || '/', 'http://localhost')
  const query: Record<string, string> = {}
  for (const [k, v] of url.searchParams.entries()) query[k] = v
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(req.headers || {})) headers[String(k).toLowerCase()] = String(v)
  const bodyText = rawBody ? rawBody.toString('utf8')
    : typeof req.body === 'string' ? req.body
    : req.body !== undefined && req.body !== null ? JSON.stringify(req.body) : ''
  const clientIp = (headers['x-forwarded-for'] || '').split(',')[0].trim()
    || headers['x-real-ip'] || ''
  return { method: req.method || 'GET', headers, query, bodyText, rawBody, clientIp }
}

export function sendResult(res: any, result: any): void {
  const statusCode = result?.statusCode || 200
  const headers = result?.headers || {}
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined) res.setHeader(k, v as any)
  }
  const body = result?.body
  if (body === undefined || body === null || body === '') {
    res.status(statusCode).end()
    return
  }
  if (typeof body === 'string' && !headers['Content-Type'] && !headers['content-type']) {
    const trimmed = body.trimStart()
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      res.setHeader('Content-Type', 'application/json')
    }
  }
  res.status(statusCode).end(typeof body === 'string' ? body : JSON.stringify(body))
}
