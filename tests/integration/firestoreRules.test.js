'use strict'
/**
 * Chạy: npm run test:integration (xem package.json — firebase emulators:exec
 * tự động khởi động Firestore Emulator, chạy toàn bộ tests/integration/,
 * tự tắt khi xong).
 *
 * Dùng @firebase/rules-unit-testing (đã thêm vào devDependencies) — test
 * này chạy các thao tác Firestore THẬT qua rules THẬT nạp từ
 * firestore.rules, không mock gì cả.
 *
 * Ưu tiên nhắm vào đúng 2 chỗ rules này TỪNG có bug thật (xem comment
 * "BUG ĐÃ FIX" ngay trong firestore.rules) — đây là quy tắc đã đề xuất ở
 * FIX_NOTES.md mục "Ghi chú cho lần audit sau": mọi khẳng định "đã verify"
 * nên có test đi kèm, không chỉ dựa vào đọc code.
 */
const { describe, test, beforeAll, afterAll, beforeEach } = require('vitest')
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require('@firebase/rules-unit-testing')
const fs = require('fs')
const path = require('path')

const TEST_PROJECT_ID = 'lama-stylers-rules-test'
let testEnv

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: TEST_PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'),
      host: 'localhost',
      port: 8080,
    },
  })
})

afterAll(async () => {
  await testEnv.cleanup()
})

beforeEach(async () => {
  await testEnv.clearFirestore()
})

describe('users/{uid} — Premium/Credit fields chỉ server-only (Admin SDK bypass rules, không test ở đây)', () => {

  test('REGRESSION (bug đã fix trong rules): update() field KHÁC (avatar) khi user đã có sẵn field "credits" — PHẢI thành công, không được vô tình chặn', async () => {
    // Đây chính xác là bug cũ: request.resource.data.keys().hasAny([...])
    // dùng cho UPDATE nhìn vào document ĐÃ MERGE (cả field cũ), nên chỉ cần
    // user đã có field 'credits' từ trước (100% user thật sau bootstrap) là
    // MỌI update khác — kể cả không đụng credits — bị chặn vĩnh viễn.
    const uid = 'user-with-existing-credits'
    // Setup: tạo doc "đã có credits" bằng quyền admin (bypass rules, mô
    // phỏng đúng trạng thái sau khi bootstrapUserDoc.js chạy qua Admin SDK).
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await adminCtx.firestore().collection('users').doc(uid).set({
        credits: 5, isPremium: false, displayName: 'Old Name',
      })
    })

    const userDb = testEnv.authenticatedContext(uid).firestore()
    // Update KHÔNG đụng tới credits/isPremium — chỉ đổi displayName.
    await assertSucceeds(
      userDb.collection('users').doc(uid).update({ displayName: 'New Name' })
    )
  })

  test('user KHÔNG được tự set credits qua create()', async () => {
    const uid = 'user-tries-cheat-create'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('users').doc(uid).set({ credits: 999999, displayName: 'Cheater' })
    )
  })

  test('user KHÔNG được tự sửa credits qua update()', async () => {
    const uid = 'user-tries-cheat-update'
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await adminCtx.firestore().collection('users').doc(uid).set({ credits: 5 })
    })
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('users').doc(uid).update({ credits: 999999 })
    )
  })

  test('user KHÔNG được tự set isPremium=true qua update()', async () => {
    const uid = 'user-tries-fake-premium'
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await adminCtx.firestore().collection('users').doc(uid).set({ isPremium: false })
    })
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('users').doc(uid).update({ isPremium: true })
    )
  })
})

describe('deletion_requests — REGRESSION (bug đã fix): collection từng bị catch-all deny chặn hoàn toàn dù có ý định cho phép', () => {
  test('user tạo deletion_request cho chính mình — PHẢI thành công (GDPR "quyền được xoá")', async () => {
    const uid = 'user-requests-deletion'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertSucceeds(
      userDb.collection('deletion_requests').add({ uid, requestedAt: new Date() })
    )
  })

  test('user KHÔNG được tạo deletion_request giả mạo cho uid khác', async () => {
    const uid = 'user-a'
    const victimUid = 'user-b'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('deletion_requests').add({ uid: victimUid, requestedAt: new Date() })
    )
  })
})

describe('clothing_items — IDOR: user A không được đọc/sửa/xoá item của user B', () => {
  const ownerUid = 'wardrobe-owner'
  const attackerUid = 'wardrobe-attacker'
  const itemId = 'item-001'

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await adminCtx.firestore().collection('clothing_items').doc(itemId).set({
        userId: ownerUid, name: 'Áo sơ mi trắng', category: 'tops',
      })
    })
  })

  test('chủ sở hữu đọc được item của chính mình', async () => {
    const ownerDb = testEnv.authenticatedContext(ownerUid).firestore()
    await assertSucceeds(ownerDb.collection('clothing_items').doc(itemId).get())
  })

  test('user khác KHÔNG đọc được item không phải của mình', async () => {
    const attackerDb = testEnv.authenticatedContext(attackerUid).firestore()
    await assertFails(attackerDb.collection('clothing_items').doc(itemId).get())
  })

  test('user khác KHÔNG sửa được item không phải của mình', async () => {
    const attackerDb = testEnv.authenticatedContext(attackerUid).firestore()
    await assertFails(
      attackerDb.collection('clothing_items').doc(itemId).update({ name: 'Bị chiếm đoạt' })
    )
  })

  test('hard-delete bị chặn TUYỆT ĐỐI, kể cả với chính chủ sở hữu (đúng thiết kế — dùng API deleteClothing soft-delete)', async () => {
    const ownerDb = testEnv.authenticatedContext(ownerUid).firestore()
    await assertFails(ownerDb.collection('clothing_items').doc(itemId).delete())
  })

  test('user không được đổi userId của item (chiếm đoạt ngược — gán item mình cho user khác, hoặc nhận item free từ user khác)', async () => {
    const ownerDb = testEnv.authenticatedContext(ownerUid).firestore()
    await assertFails(
      ownerDb.collection('clothing_items').doc(itemId).update({ userId: attackerUid })
    )
  })
})

describe('transactions — client chỉ tạo pending của chính mình, không tự set completed', () => {
  test('user tạo transaction pending cho chính mình — thành công', async () => {
    const uid = 'user-buys-premium'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertSucceeds(
      userDb.collection('transactions').doc('LS-TEST001').set({
        userId: uid, status: 'pending', packageId: 'monthly',
      })
    )
  })

  test('user KHÔNG được tự tạo transaction với status "completed" (bypass thanh toán thật)', async () => {
    const uid = 'user-tries-free-premium'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('transactions').doc('LS-TEST002').set({
        userId: uid, status: 'completed', packageId: 'yearly',
      })
    )
  })

  test('user KHÔNG được tự đổi status pending → completed (chỉ được → cancelled)', async () => {
    const uid = 'user-tries-selfconfirm'
    const txnId = 'LS-TEST003'
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await adminCtx.firestore().collection('transactions').doc(txnId).set({
        userId: uid, status: 'pending', packageId: 'monthly',
      })
    })
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('transactions').doc(txnId).update({ status: 'completed' })
    )
  })
})

describe('server-only collections — client không chạm được dù đã đăng nhập', () => {
  const collections = ['rate_limits', 'processed_webhooks', 'generation_locks', '_health']

  for (const col of collections) {
    test(`${col}: user KHÔNG đọc/ghi được dù bất kỳ uid nào`, async () => {
      const userDb = testEnv.authenticatedContext('any-user').firestore()
      await assertFails(userDb.collection(col).doc('any-doc').get())
      await assertFails(userDb.collection(col).doc('any-doc').set({ foo: 'bar' }))
    })
  }
})

describe('CATCH-ALL DENY — collection không được khai báo tường minh phải bị chặn mặc định', () => {
  test('collection lạ hoàn toàn (chưa từng khai báo trong rules) bị deny', async () => {
    const userDb = testEnv.authenticatedContext('any-user').firestore()
    await assertFails(
      userDb.collection('some_collection_that_does_not_exist_in_rules').doc('x').set({ a: 1 })
    )
  })
})

describe('notifications — REGRESSION (mục I7 FIX_NOTES.md): trước đây create:if false nhưng backend không có nơi nào ghi, toàn bộ hệ thống thông báo trong app chết', () => {
  test('user tự tạo notification cho chính mình (userId khớp, isRead=false) — PHẢI thành công', async () => {
    const uid = 'user-creates-own-notif'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertSucceeds(
      userDb.collection('notifications').add({
        userId: uid, title: 'Test', message: 'Test message',
        type: 'info', isRead: false,
      })
    )
  })

  test('user KHÔNG được tạo notification giả mạo cho uid khác', async () => {
    const uid = 'user-a'
    const victimUid = 'user-b'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('notifications').add({
        userId: victimUid, title: 'Fake', message: 'Spam', type: 'info', isRead: false,
      })
    )
  })

  test('user KHÔNG được tự tạo notification với isRead=true ngay từ đầu', async () => {
    const uid = 'user-tries-preread'
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('notifications').add({
        userId: uid, title: 'Test', message: 'Test', type: 'info', isRead: true,
      })
    )
  })

  test('user vẫn CHỈ update được field isRead — không đổi được title/message sau khi tạo', async () => {
    const uid = 'user-tries-edit-content'
    const notifId = 'notif-001'
    await testEnv.withSecurityRulesDisabled(async (adminCtx) => {
      await adminCtx.firestore().collection('notifications').doc(notifId).set({
        userId: uid, title: 'Original', message: 'Original msg', type: 'info', isRead: false,
      })
    })
    const userDb = testEnv.authenticatedContext(uid).firestore()
    await assertFails(
      userDb.collection('notifications').doc(notifId).update({ title: 'Hacked title' })
    )
    await assertSucceeds(
      userDb.collection('notifications').doc(notifId).update({ isRead: true })
    )
  })
})
