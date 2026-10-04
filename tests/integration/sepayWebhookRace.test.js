'use strict'
/**
 * Chạy: npm run test:integration
 * (script trong package.json dùng `firebase emulators:exec` — tự động
 * khởi động Firestore Emulator, chạy toàn bộ tests/integration/, rồi tự
 * tắt emulator khi xong. Không cần tự mở terminal riêng cho emulator.)
 *
 * Chạy riêng lẻ chỉ file này khi đang debug:
 *   firebase emulators:exec --only firestore \
 *     "npx vitest run tests/integration/sepayWebhookRace.test.js"
 *
 * Test này chứng minh bug E1/E2 (FIX_NOTES.md) đã fix đúng bằng hành vi
 * THẬT — gọi handler() 2 lần song song qua Promise.all, không mock Firestore.
 * Trước khi fix (chỉ dùng batch rời rạc, không runTransaction): test
 * "chỉ activate 1 lần" sẽ FAIL không ổn định (đôi khi pass do timing may
 * mắn, đôi khi fail) — đây chính là bản chất khó chịu của race condition,
 * lý do cần test chạy song song thật thay vì đọc code suy luận.
 */
const { describe, test, expect, beforeAll, beforeEach, afterAll } = require('vitest')
const crypto = require('crypto')

const TEST_PROJECT_ID = 'lama-stylers-test'
const TEST_HMAC_SECRET = 'test-secret-khong-dung-that'
const TEST_ALLOWED_IP = '172.236.138.20'  // đúng entry đầu SEPAY_ALLOWED_IPS_V4

// Set env TRƯỚC KHI require handler — sepayWebhook.js đọc process.env ở
// module-level (SEPAY_WEBHOOK_SECRET, SEPAY_EXPECTED_ACCOUNT).
process.env.SEPAY_WEBHOOK_SECRET = TEST_HMAC_SECRET
process.env.GCLOUD_PROJECT = TEST_PROJECT_ID
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || 'localhost:8080'

// lib/firebaseAdmin.js đòi FIREBASE_SERVICE_ACCOUNT phải có (throw ngay nếu
// thiếu — đúng hành vi cần cho production, KHÔNG sửa file đó chỉ để phục vụ
// test). Với FIRESTORE_EMULATOR_HOST đã set, Admin SDK tự động route toàn bộ
// traffic Firestore qua emulator local và KHÔNG verify credential thật —
// nên chỉ cần 1 JSON đủ cấu trúc bắt buộc để admin.credential.cert() không
// tự throw khi parse, private_key không cần là khoá thật hợp lệ.
if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
    project_id: TEST_PROJECT_ID,
    client_email: 'test@lama-stylers-test.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nMIIBVAIBADANBgkqhkiG9w0BAQEFAASCAT4wggE6AgEAAkEA1234567890test\n-----END PRIVATE KEY-----\n',
  })
}

// firebaseAdmin.js tự initializeApp khi require lần đầu — phải xảy ra sau
// khi FIRESTORE_EMULATOR_HOST đã set, nếu không Admin SDK sẽ cố nối production.
const { admin } = require('../../netlify/functions/lib/withAuth')
const { handler } = require('../../netlify/functions/sepayWebhook')

const db = admin.firestore()

function buildSignedEvent(payload) {
  const rawBody = JSON.stringify(payload)
  const signature = crypto.createHmac('sha256', TEST_HMAC_SECRET).update(rawBody).digest('hex')
  return {
    httpMethod: 'POST',
    isBase64Encoded: false,
    body: rawBody,
    headers: {
      'x-forwarded-for': TEST_ALLOWED_IP,
      'x-sepay-signature': signature,
    },
  }
}

describe('sepayWebhook — race condition khi 2 webhook trùng txnCode đến gần đồng thời', () => {
  const txnCode = 'LS-TESTRACE001'
  const uid = 'test-user-race-001'

  beforeEach(async () => {
    // Dọn sạch trước mỗi test — transactions, processed_webhooks, users
    await db.collection('transactions').doc(txnCode).delete().catch(() => {})
    await db.collection('processed_webhooks').doc(txnCode).delete().catch(() => {})
    await db.collection('users').doc(uid).delete().catch(() => {})

    await db.collection('transactions').doc(txnCode).set({
      orderCode: txnCode,
      userId: uid,
      packageId: 'monthly',
      status: 'pending',
      amountPaid: 0,
      email: 'test@example.com',
    })
  })

  afterAll(async () => {
    await db.collection('transactions').doc(txnCode).delete().catch(() => {})
    await db.collection('processed_webhooks').doc(txnCode).delete().catch(() => {})
    await db.collection('users').doc(uid).delete().catch(() => {})
  })

  test('2 webhook giống hệt nhau gửi song song → chỉ 1 lần activate Premium, không cộng dồn sai', async () => {
    const payload = {
      content: `Chuyen tien ${txnCode} thanh toan Lama Stylers`,
      transferAmount: 25000,  // đúng giá gói 'monthly'
      accountNumber: '',
      referenceCode: 'REF001',
    }
    const event = buildSignedEvent(payload)

    // Gọi THẬT SỰ song song — đây là điểm khác biệt với việc gọi tuần tự
    // 2 lần (sẽ luôn pass giả tạo vì request 2 luôn thấy request 1 đã set
    // xong 'processed'). Promise.all đảm bảo cả 2 request bắt đầu gần như
    // cùng lúc, đúng kịch bản SePay tự retry hoặc webhook đến trễ trùng lặp.
    const [res1, res2] = await Promise.all([handler(event), handler(event)])

    // Cả 2 request phải trả 200 (không nên có request nào bị lỗi 500) —
    // 1 trong 2 sẽ có reason 'already_processed' hoặc cùng đều 'activated'
    // tuỳ thời điểm transaction thắng, nhưng không được lỗi 500.
    expect(res1.statusCode).toBe(200)
    expect(res2.statusCode).toBe(200)

    // Điểm mấu chốt: dù cả 2 request đều chạy, user chỉ được activate
    // Premium ĐÚNG 1 LẦN — verify bằng cách đọc thẳng Firestore, không tin
    // response của handler (response có thể "trông" đúng dù logic sai).
    const userSnap = await db.collection('users').doc(uid).get()
    expect(userSnap.exists).toBe(true)
    expect(userSnap.data().isPremium).toBe(true)

    // premiumExpiry chỉ nên được set 1 lần dựa trên 'monthly' = 30 ngày kể
    // từ thời điểm activate — nếu bug tái diễn (2 lần activate cộng dồn),
    // giá trị này sẽ tương đương ~60 ngày thay vì ~30 ngày.
    const expiryMs = userSnap.data().premiumExpiry.toDate().getTime()
    const nowMs = Date.now()
    const daysFromNow = (expiryMs - nowMs) / (24 * 60 * 60 * 1000)
    expect(daysFromNow).toBeGreaterThan(25)  // ~30 ngày, biên độ an toàn
    expect(daysFromNow).toBeLessThan(35)     // KHÔNG PHẢI ~60 ngày (double-activate)

    // transactions doc phải là 'completed', KHÔNG PHẢI activate 2 lần theo
    // cách nào đó làm status/amountPaid sai lệch.
    const txnSnap = await db.collection('transactions').doc(txnCode).get()
    expect(txnSnap.data().status).toBe('completed')
    expect(txnSnap.data().amountPaid).toBe(25000)  // không phải 50000
  })

  test('2 lần chuyển THIẾU liên tiếp (underpaid) gửi song song → không mất khoản nào, cộng dồn đúng', async () => {
    const halfPrice = 12500  // nửa giá 'monthly' (25000) — cả 2 lần cộng lại mới đủ
    const payload1 = {
      content: `Chuyen tien ${txnCode} lan 1`,
      transferAmount: halfPrice,
      accountNumber: '', referenceCode: 'REF-A',
    }
    const payload2 = {
      content: `Chuyen tien ${txnCode} lan 2`,
      transferAmount: halfPrice,
      accountNumber: '', referenceCode: 'REF-B',
    }

    // Đây chính xác là kịch bản đã audit: nếu 2 webhook underpaid đọc
    // amountPaid TRƯỚC khi cái kia kịp ghi, 1 trong 2 khoản bị mất. Với
    // transaction đúng cách, dù song song, Firestore tự serialize và
    // amountPaid cuối cùng phải phản ánh ĐỦ CẢ 2 khoản.
    const [res1, res2] = await Promise.all([
      handler(buildSignedEvent(payload1)),
      handler(buildSignedEvent(payload2)),
    ])

    expect(res1.statusCode).toBe(200)
    expect(res2.statusCode).toBe(200)

    const txnSnap = await db.collection('transactions').doc(txnCode).get()
    const finalStatus = txnSnap.data().status

    // Tổng 2 lần chuyển = halfPrice * 2 = 25000 = đúng giá 'monthly' →
    // kết quả cuối phải là 'completed' với amountPaid = 25000, KHÔNG PHẢI
    // vẫn 'underpaid' với amountPaid = 12500 (chứng tỏ 1 khoản bị mất).
    expect(finalStatus).toBe('completed')
    expect(txnSnap.data().amountPaid).toBe(25000)
  })
})
