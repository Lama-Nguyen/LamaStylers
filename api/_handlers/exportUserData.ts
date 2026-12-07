import { supabase, supabaseAnon } from '../_lib/supabaseAdmin.js';
import { withTimeoutGuard } from '../_lib/withTimeout.js';
import { logInfo, logWarn, logError } from '../_lib/logger.js';
import { ALLOWED_ORIGINS, SECURITY_HEADERS } from '../_lib/constants.js';
import { parseVercelRequest, sendResult } from '../_lib/http.js';

const EXPORT_RATE_LIMIT     = 3
const EXPORT_RATE_WINDOW_MS = 60 * 60 * 1000  // 1 giờ

// Đã đăng nhập nên rate-limit theo uid (khác sendFeedback.js phải dùng IP
// vì cho phép ẩn danh). Cùng cơ chế cửa sổ trượt đơn giản: đếm trong
// EXPORT_RATE_WINDOW_MS gần nhất, reset khi cửa sổ cũ hết hạn.
// Bảng export_attempts (01_schema.sql) chỉ có id / count / expires_at —
// không có cột windowStart như DB cũ cũ, dùng expires_at làm cuối cửa sổ.
// Không dùng transaction — 2 request song song có thể cùng đọc count cũ và
// cùng +1, chấp nhận được với limit export.
async function checkExportRateLimit(uid: any) {
  const now = Date.now()
  const { data, error } = await supabase
    .from('export_attempts')
    .select('count, expires_at')
    .eq('id', uid)
    .maybeSingle()
  if (error) throw new Error(`Đọc export_attempts thất bại: ${error.message}`)

  if (!data || !data.expires_at || now > new Date(data.expires_at).getTime()) {
    const { error: upsertErr } = await supabase
      .from('export_attempts')
      .upsert({ id: uid, count: 1, expires_at: new Date(now + EXPORT_RATE_WINDOW_MS).toISOString() }, { onConflict: 'id' })
    if (upsertErr) throw new Error(`Ghi export_attempts thất bại: ${upsertErr.message}`)
    return { allowed: true }
  }

  if (data.count >= EXPORT_RATE_LIMIT) return { allowed: false }

  const { error: updateErr } = await supabase
    .from('export_attempts')
    .update({ count: data.count + 1 })
    .eq('id', uid)
  if (updateErr) throw new Error(`Ghi export_attempts thất bại: ${updateErr.message}`)
  return { allowed: true }
}

// Ký tự an toàn cho filename tải xuống — loại bỏ path separator, control
// character, và bất kỳ ký tự nào có thể ảnh hưởng Content-Disposition header
// theo cách không mong muốn. Email có thể chứa '+' (Gmail alias) hoặc ký tự
// đặc biệt khác — filename cuối cùng chỉ giữ lại [a-zA-Z0-9._-].
function safeFilenamePart(raw: any) {
  return String(raw || 'user').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60) || 'user'
}

function corsHeaders(origin: any) {
  const isAllowed = ALLOWED_ORIGINS.some((o: any) => origin === o)
  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : (ALLOWED_ORIGINS[0] || ''),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    ...SECURITY_HEADERS,
  }
}

function jsonError(statusCode: any, headers: any, code: any, message: any) {
  return {
    statusCode,
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ error: { code, message } }),
  }
}

// exportUserData trả file tải xuống (Content-Disposition), không phải JSON
// response chuẩn như các handler khác — không dùng withAuth/toVercelHandler
// (thiết kế cho JSON response, gò ép file download vào đó phải double-encode
// không cần thiết). Xác thực token bằng đúng cách withAuth.js làm
// (supabaseAnon.auth.getUser) thay cho admin.auth().verifyIdToken cũ.
async function handleRequest(ctx: any): Promise<any> {
  const headers = corsHeaders(ctx.headers?.origin || '')

  if (ctx.method === 'OPTIONS') return { statusCode: 204, headers }
  if (ctx.method !== 'POST') {
    return jsonError(405, headers, 'invalid-argument', 'Method không được hỗ trợ, chỉ nhận POST')
  }

  const authHeader = ctx.headers?.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
  if (!token) return jsonError(401, headers, 'unauthenticated', 'Cần đăng nhập')

  let uid, email
  try {
    // Như withAuth.js: ưu tiên anon client, fallback sang service_role.
    const verifier = supabaseAnon || supabase
    const { data, error } = await verifier.auth.getUser(token)
    if (error || !data?.user) throw new Error(error?.message || 'invalid token')
    uid = data.user.id
    email = data.user.email || ''
  } catch (e: any) {
    logWarn('exportUserData', null, 'verify token Supabase thất bại', { error: e.message })
    return jsonError(401, headers, 'unauthenticated', 'Token không hợp lệ hoặc đã hết hạn')
  }

  try {
    const rateCheck = await checkExportRateLimit(uid)
    if (!rateCheck.allowed) {
      logWarn('exportUserData', uid, 'Rate limit vượt ngưỡng', {})
      return jsonError(429, headers, 'resource-exhausted', `Bạn đã xuất dữ liệu tối đa ${EXPORT_RATE_LIMIT} lần/giờ. Vui lòng thử lại sau.`)
    }
  } catch (e: any) {
    // Không chặn export thật nếu bước rate-limit tự nó lỗi — thà lọt vài
    // request thừa còn hơn chặn nhầm người dùng thật.
    logWarn('exportUserData', uid, 'Rate limit check lỗi, cho qua', { error: e.message })
  }

  let body
  try { body = JSON.parse(ctx.bodyText || '{}') } catch { body = {} }
  const format = body.format || 'json'
  if (!['json', 'csv'].includes(format)) {
    return jsonError(400, headers, 'invalid-argument', 'Định dạng không hợp lệ. Chỉ hỗ trợ json hoặc csv.')
  }

  // Trước đây không có timeout guard, 5 query DB cũ tuần tự (giống
  // đúng pattern nguy hiểm đã fix ở deleteAccountData.js/E8) — dễ vượt 10s
  // hard-kill với user nhiều data. 9s: đủ margin, thấp hơn hard-kill 1s.
  let userData
  try {
    userData = await withTimeoutGuard(
      () => fetchUserData(uid, email),
      45_000,
      'Xuất dữ liệu mất nhiều thời gian hơn dự kiến. Vui lòng thử lại — nếu vẫn lỗi, liên hệ hỗ trợ.'
    )
  } catch (e: any) {
    logError('exportUserData', uid, 'fetchUserData lỗi', { error: e.message })
    const code = e.code === 'deadline-exceeded' ? 'deadline-exceeded' : 'internal'
    const status = code === 'deadline-exceeded' ? 504 : 500
    return jsonError(status, headers, code, e.message)
  }

  const filenameBase = safeFilenamePart(email.split('@')[0])
  const dateStr       = new Date().toISOString().slice(0, 10)

  let exportContent, filename, contentType
  if (format === 'json') {
    exportContent = JSON.stringify(userData, null, 2)
    filename      = `${filenameBase}_data_${dateStr}.json`
    contentType   = 'application/json'
  } else {
    exportContent = buildExportCSV(userData)
    filename      = `${filenameBase}_data_${dateStr}.csv`
    contentType   = 'text/csv'
  }

  const sizeBytes = Buffer.byteLength(exportContent, 'utf8')
  if (sizeBytes >= 5 * 1024 * 1024) {
    return jsonError(
      413, headers, 'failed-precondition',
      'Dữ liệu quá lớn để xuất trực tiếp. Vui lòng liên hệ hỗ trợ để nhận file qua email.'
    )
  }

  // Không còn ghi export_requests: 01_schema.sql không có bảng này (log
  // compliance vẫn có ở logInfo bên dưới; nếu cần bảng riêng thì thêm bảng
  // export_requests rồi khôi phục insert).
  logInfo('exportUserData', uid, 'Xuất dữ liệu thành công', { format, sizeBytes })

  return {
    statusCode: 200,
    headers: {
      ...headers,
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
    body: exportContent,
  }
}

async function fetchUserData(uid: any, email: any) {
  const data: any = {
    export_date: new Date().toISOString(),
    user_account: null,
    clothing_items: [],
    outfits: [],
    favorites: [],
    notifications: [],
    feedbacks: [],
    outfit_feedback: [],
    style_history: [],
    transactions: [],
  }

  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle()
  if (profileErr) throw new Error(`Đọc profiles thất bại: ${profileErr.message}`)
  if (profile) {
    data.user_account = { uid, email, ...profile }
  }

  // Đọc song song các bảng của user (service_role bypass RLS).
  const queries: [string, any][] = [
    ['clothing_items', supabase.from('clothing_items').select('*').eq('user_id', uid)],
    ['outfits', supabase.from('outfits').select('*').eq('user_id', uid)],
    ['favorites', supabase.from('favorites').select('*').eq('user_id', uid)],
    ['notifications', supabase.from('notifications').select('*').eq('user_id', uid)],
    ['feedbacks', supabase.from('feedbacks').select('*').eq('user_id', uid)],
    ['outfit_feedback', supabase.from('outfit_feedback').select('*').eq('user_id', uid)],
    ['style_history', supabase.from('style_history').select('*').eq('user_id', uid)],
  ]
  const results = await Promise.all(queries.map(([, q]: any) => q))
  results.forEach(({ data: rows, error }: any, i: any) => {
    const key = queries[i][0]
    if (error) throw new Error(`Đọc ${key} thất bại: ${error.message}`)
    if (key === 'style_history') {
      // style_history: PK (user_id, month), nội dung nằm trong cột data (jsonb).
      data.style_history = (rows || []).map((r: any) => ({ id: r.month, ...(r.data || {}) }))
    } else {
      data[key] = rows || []
    }
  })

  try {
    const { data: txRows, error: txErr } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', uid)
    if (txErr) throw new Error(txErr.message)
    data.transactions = txRows || []
  } catch (e: any) {
    logWarn('exportUserData', uid, 'Đọc transactions thất bại (không chặn export)', { error: e.message })
  }

  return data
}

function csvCell(value: any) {
  let text = String(value ?? '')
  // Neutralize spreadsheet formulas in user-controlled values before quoting.
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function buildExportCSV(userData: any) {
  const lines = []

  lines.push('=== USER ACCOUNT ===')
  if (userData.user_account) {
    const u = userData.user_account
    lines.push(`UID,${csvCell(u.uid)}`)
    lines.push(`Email,${csvCell(u.email)}`)
    lines.push(`Name,${csvCell(u.name || u.displayName || '')}`)
    lines.push(`Premium,${csvCell((u.is_premium ?? u.isPremium) ? 'Yes' : 'No')}`)
    lines.push(`Created,${csvCell(u.created_at || u.createdAt || '')}`)
  }

  lines.push('')
  lines.push('=== CLOTHING ITEMS ===')
  lines.push('ID,Type,Color,Pattern,Material,Fit,Season,Occasion,Uploaded')
  userData.clothing_items.forEach((item: any) => {
    lines.push(
      [item.id, item.type, item.color, item.pattern, item.material, item.fit, item.season, item.occasion, item.created_at || item.createdAt].map(csvCell).join(',')
    )
  })

  lines.push('')
  lines.push('=== OUTFITS ===')
  lines.push('ID,Occasion,Season,Notes,Created')
  userData.outfits.forEach((o: any) => {
    lines.push([o.id, o.occasion, o.season, o.notes, o.created_at || o.createdAt].map(csvCell).join(','))
  })

  lines.push('')
  lines.push('=== OUTFIT FEEDBACK ===')
  lines.push('ID,Outfit ID,Liked,Updated At')
  userData.outfit_feedback.forEach((feedback: any) => {
    lines.push([feedback.id, feedback.outfit_id || feedback.outfitId, feedback.liked, feedback.updated_at || feedback.updatedAt].map(csvCell).join(','))
  })

  lines.push('')
  lines.push('=== USER FEEDBACK ===')
  lines.push('ID,Type,Message,Email,Created At')
  userData.feedbacks.forEach((feedback: any) => {
    lines.push([feedback.id, feedback.type || '', feedback.message || feedback.content, feedback.email || '', feedback.created_at || feedback.createdAt].map(csvCell).join(','))
  })

  lines.push('')
  lines.push('=== STYLE HISTORY ===')
  lines.push('Month,Data')
  userData.style_history.forEach((history: any) => {
    lines.push([history.id, JSON.stringify(history)].map(csvCell).join(','))
  })

  lines.push('')
  lines.push('=== TRANSACTIONS ===')
  lines.push('ID,Package,Amount,Status,CreatedAt')
  userData.transactions.forEach((t: any) => {
    lines.push([t.id, t.package_id || t.package, t.amount, t.status, t.created_at || t.createdAt].map(csvCell).join(','))
  })

  lines.push('')
  lines.push(`Export Date: ${userData.export_date}`)

  return lines.join('\n')
}

export const _internals = { csvCell, buildExportCSV }

export default async function handler(req: any, res: any): Promise<void> {
  const result = await handleRequest(parseVercelRequest(req))
  sendResult(res, result)
}
