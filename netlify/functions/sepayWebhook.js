'use strict'

const crypto = require('crypto')
const { admin } = require('./lib/withAuth')
const { logInfo, logWarn, logError } = require('./lib/logger')

const db = admin.firestore()

const PACKAGES = {
  monthly:   { price: 25000,  days: 30  },
  quarterly: { price: 70000,  days: 92  },
  yearly:    { price: 250000, days: 365 },
}

const PROCESSED_WEBHOOK_TTL_MS = 90 * 24 * 60 * 60 * 1000

// Defense-in-depth: nếu merchant có nhiều tài khoản ngân hàng chung 1 webhook
// SePay, content khớp regex LS-XXXXXXXXXXXX không đủ để đảm bảo tiền chuyển
// đúng tài khoản Lama Stylers. Optional — chỉ enforce khi env var được set,
// để không chặn webhook hiện tại nếu chưa kịp cấu hình đúng số tài khoản.
const SEPAY_EXPECTED_ACCOUNT = process.env.SEPAY_EXPECTED_ACCOUNT || null

const SEPAY_ALLOWED_IPS_V4 = [
  '172.236.138.20',
  '172.233.83.68',
  '171.244.35.2',
  '151.158.108.68',
  '151.158.109.79',
  '103.255.238.139',
  '45.57.137.67',
]

const SEPAY_ALLOWED_IPS_V6 = [
  '2400:8905::2000:8cff:fe98:45cd',
  '2600:3c15::2000:8aff:fedd:874b',
]

function isIpInCidr(ip, cidr) {
  const [range, bits] = cidr.split('/')
  const mask   = ~(0xFFFFFFFF >>> parseInt(bits)) >>> 0
  const ipInt  = ip.split('.').reduce((acc, oct) => (acc << 8) + parseInt(oct), 0) >>> 0
  const rngInt = range.split('.').reduce((acc, oct) => (acc << 8) + parseInt(oct), 0) >>> 0
  return (ipInt & mask) === (rngInt & mask)
}

function isAllowedIp(rawIp) {
  const ip = rawIp?.split(',')[0]?.trim()
  if (!ip) return false
  if (ip.includes(':')) {
    return SEPAY_ALLOWED_IPS_V6.some(v6 => ip.toLowerCase() === v6.toLowerCase())
  }
  return SEPAY_ALLOWED_IPS_V4.some(entry => {
    if (!entry.includes('/')) return ip === entry
    return isIpInCidr(ip, entry)
  })
}

const TIMESTAMP_TOLERANCE_SEC = 5 * 60

function safeEqualHex(aHex, bHex) {
  try {
    const a = Buffer.from(aHex, 'hex')
    const b = Buffer.from(bHex, 'hex')
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b)
  } catch (_) {
    return false
  }
}

/**
 * Xác thực HMAC-SHA256 theo tài liệu SePay hiện tại:
 *   signature = HMAC_SHA256(secret, `${timestamp}.${rawBody}`)
 *   header    = X-SePay-Signature: sha256=<hex>, X-SePay-Timestamp: <unix giây>
 * - Có timestamp: bắt buộc nằm trong ±5 phút (chống replay) và ký theo dạng trên.
 * - Không có timestamp (webhook cấu hình cũ): fallback ký trên rawBody thuần.
 */
function verifyHmac(rawBody, receivedSig, secret, timestamp) {
  if (!secret || !receivedSig) return false
  const sig = receivedSig.replace(/^sha256=/, '')

  if (timestamp) {
    const ts = Number(timestamp)
    if (!Number.isFinite(ts)) return false
    if (Math.abs(Math.floor(Date.now() / 1000) - ts) > TIMESTAMP_TOLERANCE_SEC) return false
    const expected = crypto.createHmac('sha256', secret)
      .update(`${timestamp}.`).update(rawBody).digest('hex')
    return safeEqualHex(expected, sig)
  }

  const legacy = crypto.createHmac('sha256', secret).update(rawBody).digest('hex')
  return safeEqualHex(legacy, sig)
}

/** Chế độ API Key của SePay: header `Authorization: Apikey <key>` */
function verifyApiKey(authHeader, expectedKey) {
  if (!expectedKey || !authHeader || !authHeader.startsWith('Apikey ')) return false
  const a = Buffer.from(authHeader.slice(7).trim())
  const b = Buffer.from(expectedKey)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function generateOrderCode() {

  return `LS-${crypto.randomUUID().replace(/-/g, '').substring(0, 12).toUpperCase()}`
}

// Ref cho tx.get()/tx.set() bên trong transaction chính
function getProcessedWebhookRef(txnCode) {
  return db.collection('processed_webhooks').doc(txnCode)
}

function buildProcessedWebhookDoc(txnCode) {
  return {
    txnCode,
    processedAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt:   new Date(Date.now() + PROCESSED_WEBHOOK_TTL_MS),
  }
}

async function handler(event) {

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' }
  }

  // isBase64Encoded cờ chính thức của Netlify (và Lambda) — không dùng heuristic
  const isBase64 = event.isBase64Encoded === true
  const rawBody  = isBase64
    ? Buffer.from(event.body || '', 'base64').toString('utf8')
    : (event.body || '')
  const rawBodyBuffer = Buffer.from(rawBody, 'utf8')

  const rawIp =
    event.headers['x-nf-client-connection-ip'] ||
    event.headers['x-forwarded-for'] ||
    event.headers['x-real-ip'] ||
    event.requestContext?.identity?.sourceIp ||
    ''

  const headers = {}
  for (const [k, v] of Object.entries(event.headers || {})) headers[k.toLowerCase()] = v

  const receivedSig = headers['x-sepay-signature'] || headers['x-signature'] || ''
  const timestamp   = headers['x-sepay-timestamp'] || ''
  const hmacSecret  = process.env.SEPAY_WEBHOOK_SECRET
  const apiKey      = process.env.SEPAY_API_KEY

  // Chấp nhận 1 trong 2 cách SePay hỗ trợ (tuỳ bạn chọn khi tạo webhook):
  // HMAC-SHA256 (khuyến nghị) hoặc API Key. Phải cấu hình ít nhất 1 trong 2 env.
  const authOk =
    verifyHmac(rawBodyBuffer, receivedSig, hmacSecret, timestamp) ||
    verifyApiKey(headers['authorization'], apiKey)
  if (!authOk) {
    logWarn('sepayWebhook', null, 'Xác thực webhook thất bại (HMAC/API Key)', { rawIp })
    return { statusCode: 401, body: JSON.stringify({ error: 'Invalid signature' }) }
  }

  if (!isAllowedIp(rawIp)) {
    logWarn('sepayWebhook', null, 'IP ngoài danh sách SePay — từ chối dù HMAC hợp lệ', { rawIp })
    return { statusCode: 403, body: JSON.stringify({ error: 'IP not allowed' }) }
  }

  let payload
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON' }) }
  }

  const { content, transferAmount, accountNumber, referenceCode } = payload

  // Ngân hàng có thể bỏ dấu '-' hoặc đổi hoa/thường nội dung CK → chấp nhận 'LS-'/'LS' + 12 ký tự.
  const LS_CODE_REGEX = /LS-?([A-Z0-9]{12})/i
  const match = (content || '').match(LS_CODE_REGEX)
  if (!match) {
    logWarn('sepayWebhook', null, 'Không tìm thấy orderCode LS- trong content', { content })
    return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'no_order_code' }) }
  }
  const txnCode = `LS-${match[1].toUpperCase()}`

  if (SEPAY_EXPECTED_ACCOUNT && accountNumber && accountNumber !== SEPAY_EXPECTED_ACCOUNT) {
    logWarn('sepayWebhook', null, 'accountNumber không khớp tài khoản merchant — bỏ qua', {
      txnCode, accountNumber,
    })
    return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'wrong_account' }) }
  }

  logInfo('sepayWebhook', null, 'Webhook nhận được', { txnCode, transferAmount })

  // ── Toàn bộ đọc-check-ghi trong 1 transaction duy nhất ──────────────
  // Trước đây idempotency-check, đọc transactions, đọc users, và ghi kết
  // quả là các bước tách rời (nhiều lần .get()/.update() rời rạc). Webhook
  // duplicate (SePay tự retry, hoặc mạng làm webhook tới trễ) có thể chen
  // vào giữa các bước đó và kích hoạt/ghi nhận sai — không có gì khoá lại
  // toàn bộ luồng. runTransaction() đảm bảo: nếu 2 lệnh gọi handler này
  // chạy gần như đồng thời cho cùng txnCode, Firestore tự phát hiện xung
  // đột đọc/ghi và retry transaction thua, nên chỉ 1 trong 2 thực sự kích
  // hoạt Premium / cộng dồn underpaid.
  //
  // Cũng xử lý thêm status 'expired' (do cleanupTrigger.js đánh dấu sau 20
  // phút pending) — trước đây webhook chỉ nhận pending/underpaid, nên nếu
  // ngân hàng xử lý chậm hơn 20 phút, tiền đã chuyển nhưng Premium không
  // bao giờ được kích hoạt và không có cách nào tự khắc phục.
  let txResult
  try {
    txResult = await db.runTransaction(async (tx) => {
      // Toàn bộ tx.get() phải đứng trước mọi tx.set()/tx.update() bên dưới.
      const processedRef = getProcessedWebhookRef(txnCode)
      const processedSnap = await tx.get(processedRef)
      if (processedSnap.exists) {
        return { outcome: 'already_processed' }
      }

      // Ưu tiên docId = orderCode (unique); fallback query field cho txn cũ.
      // Nhận cả 'expired' — xem giải thích ở trên.
      let txnSnap = await tx.get(db.collection('transactions').doc(txnCode))
      let txnRef = txnSnap.ref
      if (!txnSnap.exists) {
        const q = db.collection('transactions')
          .where('orderCode', '==', txnCode)
          .where('status', 'in', ['pending', 'underpaid', 'expired'])
          .limit(1)
        const qSnap = await tx.get(q)
        if (!qSnap.empty) {
          txnSnap = qSnap.docs[0]
          txnRef = txnSnap.ref
        }
      }

      if (!txnSnap.exists || !['pending', 'underpaid', 'expired'].includes(txnSnap.data()?.status)) {
        return { outcome: 'not_found' }
      }

      const txnData = txnSnap.data()
      // Client ghi field `userId` (mbBankService.js); hỗ trợ fallback `uid` cho doc cũ
      const uid = txnData.userId || txnData.uid
      const { packageId } = txnData

      if (!uid) {
        tx.update(txnRef, {
          status: 'failed',
          failReason: 'missing_uid',
          failedAt: admin.firestore.FieldValue.serverTimestamp(),
        })
        return { outcome: 'missing_uid', txnCode }
      }

      const pkg = PACKAGES[packageId]
      if (!pkg) {
        return { outcome: 'invalid_package', txnCode, packageId }
      }

      const received = Number(transferAmount) || 0
      // 'expired' không có amountPaid cộng dồn ý nghĩa (giao dịch coi như mới
      // với khoản tiền vừa nhận) — chỉ 'underpaid' mới cộng dồn khoản cũ.
      const totalReceived = txnData.status === 'underpaid'
        ? (txnData.amountPaid || 0) + received
        : received

      if (totalReceived < pkg.price) {
        tx.update(txnRef, {
          status: 'underpaid',
          amountPaid: totalReceived,
          lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        })
        return { outcome: 'underpaid', txnCode, expected: pkg.price, received: totalReceived }
      }

      const now = admin.firestore.Timestamp.now()
      const userRef = db.collection('users').doc(uid)
      const userSnapForExpiry = await tx.get(userRef)
      const userDataForExpiry = userSnapForExpiry.data() || {}
      const currentExpiry = userDataForExpiry.premiumExpiry?.toDate?.()
      const extendBaseMs = (currentExpiry && currentExpiry.getTime() > now.toDate().getTime())
        ? currentExpiry.getTime()
        : now.toDate().getTime()
      const expiresAt = new Date(extendBaseMs + pkg.days * 24 * 60 * 60 * 1000)

      const userUpdate = {
        isPremium:           true,
        premiumSource:       'sepay',
        premiumPackage:      packageId,
        premiumActivatedAt:  now,
      }

      // Lifetime = đang isPremium nhưng không có field premiumExpiry (đã bị
      // FieldValue.delete() lúc cấp lifetime). Nếu user lifetime mua thêm 1
      // gói thanh toán thường (luôn có hạn), TUYỆT ĐỐI không set premiumExpiry
      // mới — sẽ vô tình hạ cấp tài khoản lifetime thành tài khoản có hạn.
      const isCurrentlyLifetime = userDataForExpiry.isPremium === true && userDataForExpiry.premiumExpiry === undefined
      if (isCurrentlyLifetime) {
        logWarn('sepayWebhook', uid, 'User đang Premium lifetime mua thêm gói timed — giữ nguyên lifetime, bỏ qua set premiumExpiry', {
          packageId,
        })
        // Không set userUpdate.premiumExpiry — giữ nguyên lifetime (field vẫn không tồn tại)
      } else {
        userUpdate.premiumExpiry = admin.firestore.Timestamp.fromDate(expiresAt)
      }

      tx.set(userRef, userUpdate, { merge: true })

      tx.update(txnRef, {
        status: 'completed',
        amountPaid: totalReceived,
        completedAt: now,
      })

      // Mark idempotency TRONG CÙNG transaction với activate — trước đây
      // cùng batch nhưng không cùng transaction nên vẫn có cửa sổ race;
      // giờ atomic thật sự với chính điều kiện đã đọc ở đầu hàm.
      tx.set(processedRef, buildProcessedWebhookDoc(txnCode))

      return {
        outcome: 'activated', txnCode, uid, packageId, days: pkg.days,
        // null khi giữ nguyên lifetime (isCurrentlyLifetime) — để bước gửi
        // email KHÔNG hiển thị 1 ngày hết hạn giả cho tài khoản thực chất
        // vẫn vĩnh viễn, không đổi gì (xem nhánh isCurrentlyLifetime ở trên).
        expiresAt: isCurrentlyLifetime ? null : expiresAt,
        email: txnData.email,
      }
    })
  } catch (e) {
    logError('sepayWebhook', null, 'Transaction xử lý webhook lỗi', { txnCode, error: e.message })
    return { statusCode: 500, body: JSON.stringify({ error: 'Internal error' }) }
  }

  // ── Logging + side-effect ngoài transaction (không retry lặp lại) ───
  switch (txResult.outcome) {
    case 'already_processed':
      logInfo('sepayWebhook', null, 'Webhook đã xử lý trước đó (idempotent return)', { txnCode })
      return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'already_processed' }) }

    case 'not_found':
      logWarn('sepayWebhook', null, 'Không tìm thấy giao dịch pending/underpaid/expired', { txnCode })
      return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'not_found' }) }

    case 'missing_uid':
      logError('sepayWebhook', null, 'Transaction thiếu userId — không thể kích hoạt Premium', { txnCode: txResult.txnCode })
      return { statusCode: 200, body: JSON.stringify({ success: false, reason: 'missing_uid' }) }

    case 'invalid_package':
      logError('sepayWebhook', null, 'packageId không hợp lệ', { txnCode: txResult.txnCode, packageId: txResult.packageId })
      return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'invalid_package' }) }

    case 'underpaid':
      logWarn('sepayWebhook', null, 'Thanh toán chưa đủ', {
        txnCode: txResult.txnCode, expected: txResult.expected, received: txResult.received,
      })
      return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'underpaid' }) }

    case 'activated': {
      const { txnCode: code, uid, packageId, days, expiresAt, email } = txResult
      logInfo('sepayWebhook', uid, 'Premium kích hoạt thành công', {
        txnCode: code, packageId, days, expiresAt: expiresAt ? expiresAt.toISOString() : 'lifetime (giữ nguyên)',
      })

      try {
        const userSnap = await db.collection('users').doc(uid).get()
        const userData = userSnap.data() || {}
        const { sendPremiumConfirmEmail } = require('./lib/emailHelper')
        await sendPremiumConfirmEmail({
          to: userData.email || email,
          name: userData.name || 'bạn',
          packageId,
          expiresAt,
        })
      } catch (e) {
        logWarn('sepayWebhook', uid, 'Gửi email xác nhận thất bại (không chặn flow)', { error: e.message })
      }

      return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'activated', txnCode: code }) }
    }

    default:
      logError('sepayWebhook', null, 'Transaction trả outcome không xác định', { txnCode, outcome: txResult.outcome })
      return { statusCode: 500, body: JSON.stringify({ error: 'Internal error' }) }
  }
}

exports.handler = handler

exports.generateOrderCode = generateOrderCode
