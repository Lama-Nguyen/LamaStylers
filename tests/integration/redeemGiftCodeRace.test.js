'use strict'
/**
 * Chạy: npm run test:integration (xem package.json — firebase emulators:exec
 * tự động khởi động Firestore Emulator, chạy toàn bộ tests/integration/,
 * tự tắt khi xong).
 *
 * KHÔNG dùng Firebase Auth Emulator thật — thay vào đó mock trực tiếp
 * admin.auth().verifyIdToken() bằng vi.spyOn(). Lý do: tạo ID token thật hợp
 * lệ qua Auth Emulator đòi hỏi gọi đúng REST endpoint của emulator (định
 * dạng request cụ thể) mà không có tài liệu/khả năng chạy thử để tự tin
 * xác nhận 100% cú pháp trong môi trường viết test này — mock trực tiếp là
 * cách chắc chắn đúng, và bài test này quan tâm tới Firestore transaction,
 * không phải tới việc auth flow (đã có unit-test riêng ở lib/withAuth.js
 * nếu cần, không phải trọng tâm ở đây).
 */
const { describe, test, expect, vi, beforeEach, afterAll } = require('vitest')

const TEST_PROJECT_ID = 'lama-stylers-test'
const TEST_UID = 'test-user-giftcode-001'

process.env.GCLOUD_PROJECT = TEST_PROJECT_ID
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || 'localhost:8080'
// Bật dev codes để test không phụ thuộc GIFT_CODES_JSON thật — xem
// loadGiftCodes() trong redeemGiftCode.js, chỉ load nếu bật tường minh.
process.env.GIFT_CODES_ALLOW_DEV = '1'

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
    project_id: TEST_PROJECT_ID,
    client_email: 'test@lama-stylers-test.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nMIIBVAIBADANBgkqhkiG9w0BAQEFAASCAT4wggE6AgEAAkEA1234567890test\n-----END PRIVATE KEY-----\n',
  })
}

const { admin } = require('../../netlify/functions/lib/withAuth')
const { handler: redeemGiftCodeHandler } = require('../../netlify/functions/redeemGiftCode')

const db = admin.firestore()

// Mock verifyIdToken TRƯỚC mỗi test — trả về đúng shape { uid } mà
// withAuth.js cần (xem lib/withAuth.js dòng 67-68: decoded.uid).
function mockAuthAs(uid) {
  vi.spyOn(admin.auth(), 'verifyIdToken').mockResolvedValue({ uid })
}

function buildAuthedEvent(body) {
  return {
    httpMethod: 'POST',
    isBase64Encoded: false,
    body: JSON.stringify(body),
    headers: {
      'content-type': 'application/json',
      'authorization': 'Bearer fake-token-mocked',
      'origin': 'http://localhost:5173',  // khớp ALLOWED_ORIGINS dev mặc định trong constants.js
    },
  }
}

describe('redeemGiftCode — double-redeem race condition khi 2 request cùng code gửi song song', () => {

  beforeEach(async () => {
    mockAuthAs(TEST_UID)
    await db.collection('users').doc(TEST_UID).delete().catch(() => {})
    await db.collection('gift_code_attempts').doc(TEST_UID).delete().catch(() => {})
  })

  afterAll(async () => {
    vi.restoreAllMocks()
    await db.collection('users').doc(TEST_UID).delete().catch(() => {})
    await db.collection('gift_code_attempts').doc(TEST_UID).delete().catch(() => {})
  })

  test('2 request cùng gift code gửi song song → credits chỉ cộng ĐÚNG 1 LẦN, không double', async () => {
    // DEV_3DAY: { type: 'timed', days: 3, credits: 100 } — xem loadGiftCodes()
    const event = buildAuthedEvent({ code: 'DEV_3DAY' })

    // Gọi THẬT SỰ song song — đây là kịch bản double-click/script gửi 2
    // request đồng thời đã audit, không phải gọi tuần tự (sẽ luôn pass giả
    // tạo vì request 2 luôn thấy request 1 đã ghi usedGiftCodes xong).
    const [res1, res2] = await Promise.all([
      redeemGiftCodeHandler(event),
      redeemGiftCodeHandler(event),
    ])

    // Không được có request nào lỗi 500 — 1 trong 2 phải là 409
    // (already-exists, đúng theo HttpsError → CODE_TO_STATUS map trong
    // withAuth.js), cái còn lại 200.
    const statusCodes = [res1.statusCode, res2.statusCode].sort()
    expect(statusCodes).toEqual([200, 409])

    // Điểm mấu chốt: đọc thẳng Firestore, không tin response — credits
    // phải là ĐÚNG 100 (1 lần), KHÔNG PHẢI 200 (2 lần cộng dồn qua
    // FieldValue.increment chạy 2 lần do race condition).
    const userSnap = await db.collection('users').doc(TEST_UID).get()
    expect(userSnap.exists).toBe(true)
    expect(userSnap.data().credits).toBe(100)

    // usedGiftCodes (arrayUnion) tự dedupe nên luôn chỉ có 1 phần tử dù có
    // bug hay không — đây KHÔNG PHẢI signal đáng tin để phát hiện double-
    // redeem (đúng lý do bug gốc khó phát hiện qua đọc code nếu chỉ nhìn
    // usedGiftCodes). Test credits (increment, không tự dedupe) mới là
    // signal đúng.
    expect(userSnap.data().usedGiftCodes).toEqual(['DEV_3DAY'])
  })

  test('gift code KHÔNG timed (lifetime) gửi song song → isPremium=true, không có premiumExpiry sai lệch', async () => {
    const event = buildAuthedEvent({ code: 'DEV_FOREVER' })
    const [res1, res2] = await Promise.all([
      redeemGiftCodeHandler(event),
      redeemGiftCodeHandler(event),
    ])
    const statusCodes = [res1.statusCode, res2.statusCode].sort()
    expect(statusCodes).toEqual([200, 409])

    const userSnap = await db.collection('users').doc(TEST_UID).get()
    expect(userSnap.data().isPremium).toBe(true)
    expect(userSnap.data().credits).toBe(100)  // đúng 1 lần, không double
  })
})
