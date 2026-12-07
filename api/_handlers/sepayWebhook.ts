import { supabase } from '../_lib/withAuth.js';
import { logInfo, logWarn, logError } from '../_lib/logger.js';
import * as crypto from 'node:crypto';
import { parseVercelRequest, readRawBody, sendResult } from '../_lib/http.js';

// sepayWebhook — Supabase.
//
// Map DB cũ → Supabase:
//   processed_webhooks/{sepay id} → bảng processed_webhooks
//   { id = String(sepay id), payload jsonb, expires_at }.
//   Idempotency: check row tồn tại ở đầu (trả already_processed), ghi row
//   trong nhánh underpaid / activated — giữ đúng ngữ nghĩa bản cũ (chỉ ghi
//   khi tiền đã được xử lý; not_found / invalid_package không ghi, để
//   SePay retry sau vẫn xử lý được khi txn xuất hiện). Lưu ý: không còn
//   runTransaction nên 2 webhook cùng id tới đúng cùng lúc vẫn có cửa sổ
//   race nhỏ — xem ghi chú ở bước xử lý chính.
//   transactions/{orderCode} → bảng transactions, tìm bằng order_code
//   (client mbBankService.js ghi cả id = orderCode và order_code = orderCode,
//   nhưng 01_schema.sql khai báo id uuid nên query theo order_code mới
//   type-safe). orderCode → order_code, userId → user_id, packageId →
//   package_id, amountPaid → amount_paid, lastWebhookAt → last_webhook_at,
//   completedAt → completed_at, status giữ nguyên.
//   users/{uid} { isPremium, premiumExpiry, premiumSource, premiumPackage,
//   premiumActivatedAt } → profiles { is_premium, premium_expiry,
//   premium_source, premium_package, premium_activated_at } (ISO string).
//   Timestamp.now() / serverTimestamp() → new Date().toISOString().
//   runTransaction → các bước supabase tuần tự, có check tường minh.
//
// LƯU Ý SCHEMA (cần bổ sung vào 01_schema.sql trước khi chạy thật, nếu
// chưa có — xem báo cáo migration): transactions cần thêm cột amount_paid
// numeric, last_webhook_at timestamptz, completed_at timestamptz, và status
// check cần chấp nhận thêm 'failed' + 'expired' (bản cũ dùng cả 2; hiện
// chỉ có pending/completed/cancelled/underpaid). Vì vậy nhánh missing_uid
// dưới đây KHÔNG ghi status 'failed' (sẽ vi phạm check constraint) mà giữ
// nguyên txn và chỉ log + trả missing_uid.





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

function isIpInCidr(ip: any, cidr: any) {
  const [range, bits] = cidr.split('/')
  const mask   = ~(0xFFFFFFFF >>> parseInt(bits)) >>> 0
  const ipInt  = ip.split('.').reduce((acc: any, oct: any) => (acc << 8) + parseInt(oct), 0) >>> 0
  const rngInt = range.split('.').reduce((acc: any, oct: any) => (acc << 8) + parseInt(oct), 0) >>> 0
  return (ipInt & mask) === (rngInt & mask)
}

function isAllowedIp(rawIp: any) {
  const ip = rawIp?.split(',')[0]?.trim()
  if (!ip) return false
  if (ip.includes(':')) {
    return SEPAY_ALLOWED_IPS_V6.some((v6: any) => ip.toLowerCase() === v6.toLowerCase())
  }
  return SEPAY_ALLOWED_IPS_V4.some((entry: any) => {
    if (!entry.includes('/')) return ip === entry
    return isIpInCidr(ip, entry)
  })
}

const TIMESTAMP_TOLERANCE_SEC = 5 * 60

function safeEqualHex(aHex: any, bHex: any) {
  try {
    const a = Buffer.from(aHex, 'hex')
    const b = Buffer.from(bHex, 'hex')
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b)
  } catch (_: any) {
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
function verifyHmac(rawBody: any, receivedSig: any, secret: any, timestamp: any) {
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
function verifyApiKey(authHeader: any, expectedKey: any) {
  if (!expectedKey || !authHeader || !authHeader.startsWith('Apikey ')) return false
  const a = Buffer.from(authHeader.slice(7).trim())
  const b = Buffer.from(expectedKey)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function generateOrderCode() {

  return `LS-${crypto.randomUUID().replace(/-/g, '').substring(0, 12).toUpperCase()}`
}

// Ghi dấu webhook đã xử lý (idempotency). Trả về false nếu insert lỗi
// vì đã tồn tại (đã xử lý trước đó) — caller tự quyết định theo outcome.
async function markProcessedWebhook(txnCode: any, sepayTransactionId: any, payload: any) {
  const { error } = await supabase
    .from('processed_webhooks')
    .insert({
      id: String(sepayTransactionId),
      payload: payload ?? { txnCode, sepayTransactionId: String(sepayTransactionId) },
      expires_at: new Date(Date.now() + PROCESSED_WEBHOOK_TTL_MS).toISOString(),
    })
  if (error) {
    // 23505 = đã có row này (webhook trùng tới cùng lúc) — không phải lỗi
    // nghiêm trọng ở nhánh underpaid/activated vì txn đã được xử lý 1 lần.
    if (error.code === '23505') return false
    throw error
  }
  return true
}

async function handleRequest(ctx: any): Promise<any> {

  if (ctx.method !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' }
  }

  // Raw body đã đọc từ stream ở handler (bodyParser tắt) — dùng đúng buffer đó để verify HMAC.
  const rawBodyBuffer = ctx.rawBody || Buffer.from(ctx.bodyText || '', 'utf8')
  const rawBody = rawBodyBuffer.toString('utf8')

  const rawIp =
    ctx.headers['x-forwarded-for'] ||
    ctx.headers['x-real-ip'] ||
    ctx.clientIp ||
    ''

  const headers: any = {}
  for (const [k, v] of Object.entries(ctx.headers || {})) headers[k.toLowerCase()] = v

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

  const { id: sepayTransactionId, content, transferAmount, accountNumber } = payload

  // SePay documents `id` as its stable transaction ID, identical across
  // retries/replays. It is the event idempotency key; orderCode alone would
  // incorrectly collapse distinct partial payments into one event.
  if (!Number.isSafeInteger(sepayTransactionId) || sepayTransactionId <= 0) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid transaction id' }) }
  }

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

  // ── Xử lý chính: các bước Supabase tuần tự (thay runTransaction) ────
  // Trước đây idempotency-check, đọc transactions, đọc users, và ghi kết
  // quả nằm trong 1 transaction DB cũ duy nhất. Nay mỗi bước là 1 gọi
  // Supabase riêng, theo đúng thứ tự cũ: check processed → đọc txn → đọc
  // profile → ghi profile/txn → ghi processed. Vì không còn transaction
  // Postgres, 2 webhook cùng id tới đúng cùng lúc có thể cùng vượt qua
  // bước check processed trước khi bên nào kịp ghi — cửa sổ race nhỏ này
  // chỉ đóng lại được bằng RPC transaction Postgres (xem báo cáo migration);
  // SePay retry thông thường (cách nhau giây) vẫn được chặn bởi check đầu.
  //
  // Cũng xử lý thêm status 'expired' (do cleanupTrigger.js đánh dấu sau 20
  // phút pending) — trước đây webhook chỉ nhận pending/underpaid, nên nếu
  // ngân hàng xử lý chậm hơn 20 phút, tiền đã chuyển nhưng Premium không
  // bao giờ được kích hoạt và không có cách nào tự khắc phục.
  let txResult
  try {
    txResult = await (async () => {
      // 1. Idempotency check: SePay id đã xử lý chưa?
      const { data: processed, error: processedError } = await supabase
        .from('processed_webhooks')
        .select('id')
        .eq('id', String(sepayTransactionId))
        .maybeSingle()
      if (processedError) throw processedError
      if (processed) {
        return { outcome: 'already_processed' }
      }

      // 2. Tìm transaction theo order_code, nhận cả 'expired'.
      // (Bản cũ ưu tiên docId = orderCode rồi fallback query field —
      // Supabase chỉ cần 1 query theo order_code.)
      const { data: txn, error: txnError } = await supabase
        .from('transactions')
        .select('*')
        .eq('order_code', txnCode)
        .in('status', ['pending', 'underpaid', 'expired'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (txnError) throw txnError

      if (!txn || !['pending', 'underpaid', 'expired'].includes(txn.status)) {
        return { outcome: 'not_found' }
      }

      // Client ghi field `user_id` (mbBankService.js); hỗ trợ fallback `uid` cho row cũ
      const uid = txn.user_id || txn.uid
      const packageId = txn.package_id

      if (!uid) {
        // Schema đã mở rộng status (patch 2026-11-29): ghi 'failed' để
        // giao dịch không rõ chủ không bị kẹt ở 'pending' mãi.
        await supabase.from('transactions').update({ status: 'failed' }).eq('id', txn.id)
        return { outcome: 'missing_uid', txnCode }
      }

      const pkg = (PACKAGES as any)[packageId]
      if (!pkg) {
        return { outcome: 'invalid_package', txnCode, packageId }
      }

      const received = Number(transferAmount) || 0
      // 'expired' không có amountPaid cộng dồn ý nghĩa (giao dịch coi như mới
      // với khoản tiền vừa nhận) — chỉ 'underpaid' mới cộng dồn khoản cũ.
      const totalReceived = txn.status === 'underpaid'
        ? (txn.amount_paid || 0) + received
        : received

      const nowIso = new Date().toISOString()

      if (totalReceived < pkg.price) {
        const { error: underpaidError } = await supabase
          .from('transactions')
          .update({
            status: 'underpaid',
            amount_paid: totalReceived,
            last_webhook_at: nowIso,
          })
          .eq('id', txn.id)
        if (underpaidError) throw underpaidError
        await markProcessedWebhook(txnCode, sepayTransactionId, payload)
        return { outcome: 'underpaid', txnCode, expected: pkg.price, received: totalReceived }
      }

      // 3. Đủ tiền → kích hoạt Premium (cộng dồn từ hạn hiện tại nếu còn hạn).
      const { data: userData, error: userError } = await supabase
        .from('profiles')
        .select('is_premium, premium_expiry')
        .eq('id', uid)
        .maybeSingle()
      if (userError) throw userError
      const currentExpiryMs = userData?.premium_expiry
        ? new Date(userData.premium_expiry).getTime()
        : NaN
      const nowMs = Date.now()
      const extendBaseMs = (Number.isFinite(currentExpiryMs) && currentExpiryMs > nowMs)
        ? currentExpiryMs
        : nowMs
      const expiresAt = new Date(extendBaseMs + pkg.days * 24 * 60 * 60 * 1000)

      const userUpdate: any = {
        is_premium: true,
        premium_source: 'sepay',
        premium_package: packageId,
        premium_activated_at: nowIso,
      }

      // Lifetime = đang isPremium nhưng không có premium_expiry (null).
      // Nếu user lifetime mua thêm 1 gói thanh toán thường (luôn có hạn),
      // TUYỆT ĐỐI không set premium_expiry mới — sẽ vô tình hạ cấp tài
      // khoản lifetime thành tài khoản có hạn.
      const isCurrentlyLifetime = userData?.is_premium === true && userData?.premium_expiry == null
      if (isCurrentlyLifetime) {
        logWarn('sepayWebhook', uid, 'User đang Premium lifetime mua thêm gói timed — giữ nguyên lifetime, bỏ qua set premiumExpiry', {
          packageId,
        })
        // Không set userUpdate.premium_expiry — giữ nguyên lifetime (vẫn null)
      } else {
        userUpdate.premium_expiry = expiresAt.toISOString()
      }

      const { error: profileUpdateError } = await supabase
        .from('profiles')
        .update(userUpdate)
        .eq('id', uid)
      if (profileUpdateError) throw profileUpdateError

      const { error: txnUpdateError } = await supabase
        .from('transactions')
        .update({
          status: 'completed',
          amount_paid: totalReceived,
          completed_at: nowIso,
        })
        .eq('id', txn.id)
      if (txnUpdateError) throw txnUpdateError

      // Mark idempotency SAU khi activate — cùng thứ tự với bản cũ (ghi
      // processed trong cùng transaction với activate); nếu ghi processed
      // lỗi, SePay retry sẽ thấy txn đã 'completed' → not_found, không
      // kích hoạt lần 2.
      await markProcessedWebhook(txnCode, sepayTransactionId, payload)

      return {
        outcome: 'activated', txnCode, uid, packageId, days: pkg.days,
        // null khi giữ nguyên lifetime (isCurrentlyLifetime) — để bước gửi
        // email KHÔNG hiển thị 1 ngày hết hạn giả cho tài khoản thực chất
        // vẫn vĩnh viễn, không đổi gì (xem nhánh isCurrentlyLifetime ở trên).
        expiresAt: isCurrentlyLifetime ? null : expiresAt,
        email: txn.user_email,
      }
    })()
  } catch (e: any) {
    logError('sepayWebhook', null, 'Xử lý webhook lỗi', { txnCode, error: e.message })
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
      const { txnCode: code, uid, packageId, days, expiresAt } = txResult
      logInfo('sepayWebhook', uid, 'Premium kích hoạt thành công', {
        txnCode: code, packageId, days, expiresAt: expiresAt ? expiresAt.toISOString() : 'lifetime (giữ nguyên)',
      })

      // Không còn gửi email (Resend đã gỡ theo yêu cầu).
      // Xác nhận Premium bằng thông báo trong app thay cho email.
      try {
        await supabase.from('notifications').insert({
          user_id: uid,
          title: 'Premium đã kích hoạt',
          message: `Gói ${packageId} đã kích hoạt${expiresAt ? ' đến ' + new Date(expiresAt).toLocaleDateString('vi-VN') : ' trọn đời'}. Cảm ơn bạn đã ủng hộ Lama Stylers!`,
          type: 'premium',
          is_read: false,
        })
      } catch (e: any) {
        logWarn('sepayWebhook', uid, 'Tạo thông báo Premium thất bại (không chặn flow)', { error: e.message })
      }

      return { statusCode: 200, body: JSON.stringify({ success: true, reason: 'activated', txnCode: code }) }
    }

    default:
      logError('sepayWebhook', null, 'Transaction trả outcome không xác định', { txnCode, outcome: txResult.outcome })
      return { statusCode: 500, body: JSON.stringify({ error: 'Internal error' }) }
  }
}


export { generateOrderCode };

export const config = { api: { bodyParser: false } }

export default async function handler(req: any, res: any): Promise<void> {
  // bodyParser TẮT: đọc raw body từ stream để verify HMAC SePay.
  const rawBodyBuffer = await readRawBody(req)
  const result = await handleRequest(parseVercelRequest(req, rawBodyBuffer.length > 0 ? rawBodyBuffer : null))
  sendResult(res, result)
}
