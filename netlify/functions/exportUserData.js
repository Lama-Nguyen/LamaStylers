'use strict'
const { admin }                       = require('./lib/withAuth')
const { withTimeoutGuard }            = require('./lib/withTimeout')
const { logInfo, logWarn, logError }  = require('./lib/logger')
const { ALLOWED_ORIGINS, SECURITY_HEADERS } = require('./lib/constants')

const db = admin.firestore()

const EXPORT_RATE_LIMIT     = 3
const EXPORT_RATE_WINDOW_MS = 60 * 60 * 1000  // 1 giờ

// Đã đăng nhập nên rate-limit theo uid (khác sendFeedback.js phải dùng IP
// vì cho phép ẩn danh). Cùng cơ chế cửa sổ trượt đơn giản: đếm trong
// EXPORT_RATE_WINDOW_MS gần nhất, reset khi cửa sổ cũ hết hạn.
async function checkExportRateLimit(uid) {
  const ref = db.collection('export_attempts').doc(uid)
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const now  = Date.now()
    const data = snap.exists ? snap.data() : null

    if (!data || !data.windowStart || (now - data.windowStart.toMillis()) > EXPORT_RATE_WINDOW_MS) {
      tx.set(ref, {
        count: 1, windowStart: admin.firestore.Timestamp.now(),
        expiresAt: new Date(now + EXPORT_RATE_WINDOW_MS), uid,
      })
      return { allowed: true }
    }

    if (data.count >= EXPORT_RATE_LIMIT) return { allowed: false }

    tx.update(ref, { count: admin.firestore.FieldValue.increment(1) })
    return { allowed: true }
  })
}

// Ký tự an toàn cho filename tải xuống — loại bỏ path separator, control
// character, và bất kỳ ký tự nào có thể ảnh hưởng Content-Disposition header
// theo cách không mong muốn. Email có thể chứa '+' (Gmail alias) hoặc ký tự
// đặc biệt khác — filename cuối cùng chỉ giữ lại [a-zA-Z0-9._-].
function safeFilenamePart(raw) {
  return String(raw || 'user').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60) || 'user'
}

function corsHeaders(origin) {
  const isAllowed = ALLOWED_ORIGINS.some((o) => origin === o)
  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : (ALLOWED_ORIGINS[0] || ''),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    ...SECURITY_HEADERS,
  }
}

function jsonError(statusCode, headers, code, message) {
  return {
    statusCode,
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ error: { code, message } }),
  }
}

// exportUserData trả file tải xuống (Content-Disposition), không phải JSON
// response chuẩn như các handler khác — không dùng withAuth/toNetlifyHandler
// (thiết kế cho JSON response, gò ép file download vào đó phải double-encode
// không cần thiết). Copy đúng phần verify token + CORS quan trọng từ
// withAuth.js, dùng riêng cho đúng nhu cầu handler này.
exports.handler = async function handler(event) {
  const headers = corsHeaders(event.headers?.origin || event.headers?.Origin || '')

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers }
  if (event.httpMethod !== 'POST') {
    return jsonError(405, headers, 'invalid-argument', 'Method không được hỗ trợ, chỉ nhận POST')
  }

  const authHeader = event.headers?.authorization || event.headers?.Authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
  if (!token) return jsonError(401, headers, 'unauthenticated', 'Cần đăng nhập')

  let uid, email
  try {
    const decoded = await admin.auth().verifyIdToken(token)
    uid = decoded.uid
    email = decoded.email || ''
  } catch (e) {
    logWarn('exportUserData', null, 'verifyIdToken thất bại', { error: e.message })
    return jsonError(401, headers, 'unauthenticated', 'Token không hợp lệ hoặc đã hết hạn')
  }

  try {
    const rateCheck = await checkExportRateLimit(uid)
    if (!rateCheck.allowed) {
      logWarn('exportUserData', uid, 'Rate limit vượt ngưỡng', {})
      return jsonError(429, headers, 'resource-exhausted', `Bạn đã xuất dữ liệu tối đa ${EXPORT_RATE_LIMIT} lần/giờ. Vui lòng thử lại sau.`)
    }
  } catch (e) {
    // Không chặn export thật nếu bước rate-limit tự nó lỗi — thà lọt vài
    // request thừa còn hơn chặn nhầm người dùng thật.
    logWarn('exportUserData', uid, 'Rate limit check lỗi, cho qua', { error: e.message })
  }

  let body
  try { body = JSON.parse(event.body || '{}') } catch { body = {} }
  const format = body.format || 'json'
  if (!['json', 'csv'].includes(format)) {
    return jsonError(400, headers, 'invalid-argument', 'Định dạng không hợp lệ. Chỉ hỗ trợ json hoặc csv.')
  }

  // Trước đây không có timeout guard, 5 query Firestore tuần tự (giống
  // đúng pattern nguy hiểm đã fix ở deleteAccountData.js/E8) — dễ vượt 10s
  // hard-kill với user nhiều data. 9s: đủ margin, thấp hơn hard-kill 1s.
  let userData
  try {
    userData = await withTimeoutGuard(
      () => fetchUserData(uid, email),
      9_000,
      'Xuất dữ liệu mất nhiều thời gian hơn dự kiến. Vui lòng thử lại — nếu vẫn lỗi, liên hệ hỗ trợ.'
    )
  } catch (e) {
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

  // Ghi log yêu cầu export — fire-and-forget, không chặn response nếu ghi
  // lỗi (compliance log là phụ, không nên khiến user không tải được data
  // vì lỗi ghi log).
  db.collection('export_requests').add({
    uid, email, format,
    exportedAt: admin.firestore.FieldValue.serverTimestamp(),
  }).catch(e => logWarn('exportUserData', uid, 'Ghi export_requests thất bại (không chặn)', { error: e.message }))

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

async function fetchUserData(uid, email) {
  const data = {
    export_date: new Date().toISOString(),
    user_account: null,
    clothing_items: [],
    outfits: [],
    favorites: [],
    notifications: [],
    transactions: [],
  }

  const userDoc = await db.collection('users').doc(uid).get()
  // exists là PROPERTY (boolean) trên DocumentSnapshot, không phải method —
  // userDoc.exists() throw TypeError ngay lập tức, 100% mọi lần gọi. Đây
  // là bug crash-chắc-chắn, không phải bug tiềm ẩn.
  if (userDoc.exists) {
    data.user_account = { uid, email, ...userDoc.data() }
  }

  const clothingSnap = await db.collection('clothing_items').where('userId', '==', uid).get()
  clothingSnap.forEach(d => data.clothing_items.push({ id: d.id, ...d.data() }))

  const outfitsSnap = await db.collection('outfits').where('userId', '==', uid).get()
  outfitsSnap.forEach(d => data.outfits.push({ id: d.id, ...d.data() }))

  const favSnap = await db.collection('favorites').where('userId', '==', uid).get()
  favSnap.forEach(d => data.favorites.push({ id: d.id, ...d.data() }))

  const notifSnap = await db.collection('notifications').where('userId', '==', uid).get()
  notifSnap.forEach(d => data.notifications.push({ id: d.id, ...d.data() }))

  try {
    const txSnap = await db.collection('transactions').where('userId', '==', uid).get()
    txSnap.forEach(d => data.transactions.push({ id: d.id, ...d.data() }))
  } catch (e) {
    logWarn('exportUserData', uid, 'Đọc transactions thất bại (không chặn export)', { error: e.message })
  }

  return data
}

function buildExportCSV(userData) {
  const lines = []

  lines.push('=== USER ACCOUNT ===')
  if (userData.user_account) {
    const u = userData.user_account
    lines.push(`UID,${u.uid}`)
    lines.push(`Email,${u.email}`)
    lines.push(`Name,${u.displayName || ''}`)
    lines.push(`Premium,${u.isPremium ? 'Yes' : 'No'}`)
    lines.push(`Created,${u.createdAt || ''}`)
  }

  lines.push('')
  lines.push('=== CLOTHING ITEMS ===')
  lines.push('ID,Type,Color,Pattern,Material,Fit,Season,Occasion,Uploaded')
  userData.clothing_items.forEach(item => {
    lines.push(
      `${item.id},"${item.type || ''}","${item.color || ''}","${item.pattern || ''}",` +
      `"${item.material || ''}","${item.fit || ''}","${item.season || ''}","${item.occasion || ''}","${item.createdAt || ''}"`
    )
  })

  lines.push('')
  lines.push('=== OUTFITS ===')
  lines.push('ID,Occasion,Season,Notes,Created')
  userData.outfits.forEach(o => {
    lines.push(`${o.id},"${o.occasion || ''}","${o.season || ''}","${o.notes || ''}","${o.createdAt || ''}"`)
  })

  lines.push('')
  lines.push('=== TRANSACTIONS ===')
  lines.push('ID,Package,Amount,Status,CreatedAt')
  userData.transactions.forEach(t => {
    lines.push(`${t.id},"${t.package || ''}","${t.amount || ''}","${t.status || ''}","${t.createdAt || ''}"`)
  })

  lines.push('')
  lines.push(`Export Date: ${userData.export_date}`)

  return lines.join('\n')
}
