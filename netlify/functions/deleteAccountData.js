'use strict'
const { logError, logInfo, logWarn } = require('./lib/logger')
const { withAuth, HttpsError, admin } = require('./lib/withAuth')
const { deleteImages }                = require('./lib/cloudinary')
const { withTimeoutGuard }            = require('./lib/withTimeout')

const db = admin.firestore()
const BATCH_LIMIT = 400

async function deleteAllMatching(query) {
  const snap = await query.get()
  if (snap.empty) return 0
  // Chia nhỏ batch tránh giới hạn 500 ops
  for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
    const chunk = snap.docs.slice(i, i + BATCH_LIMIT)
    const batch = db.batch()
    chunk.forEach(d => batch.delete(d.ref))
    await batch.commit()
  }
  return snap.size
}

// Collections có field userId
const USER_ID_COLLECTIONS = [
  'clothing_items',
  'outfits',
  'favorites',
  'notifications',
  'feedbacks',
  'transactions',
  'rate_limits',      // ✅ đúng field: rateLimits.js ghi `userId`
]

// Collections có field uid
const UID_COLLECTIONS = [
  'pending_uploads',
  'generation_locks',
  'bonus_grants',
  'processed_webhooks',  // không quan trọng nhưng dọn sạch
]

async function deleteCollectionByField(col, field, uid) {
  try {
    const count = await deleteAllMatching(db.collection(col).where(field, '==', uid))
    return { col, count }
  } catch (e) {
    logError('deleteAccountData', uid, `Lỗi xóa ${col}`, { error: e.message })
    return { col, count: -1 }
  }
}

async function deleteHavyQuota(uid) {
  // havy_quota là subcollection: /havy_quota/{uid}/daily/{dateKey}
  try {
    const quotaSnap = await db.collection('havy_quota').doc(uid).collection('daily').get()
    if (!quotaSnap.empty) {
      const batch = db.batch()
      quotaSnap.docs.forEach(d => batch.delete(d.ref))
      await batch.commit()
    }
    return { col: 'havy_quota', count: quotaSnap.size }
  } catch (e) {
    logError('deleteAccountData', uid, 'Lỗi xóa havy_quota', { error: e.message })
    return { col: 'havy_quota', count: -1 }
  }
}

const vercelHandler = withAuth(async (request) => {
  const uid = request.auth.uid

  // Toàn bộ luồng bọc trong timeout guard — trước đây không có, nên nếu
  // user có nhiều clothing_items/outfits (vài trăm item qua nhiều tháng
  // sử dụng), tổng thời gian (đọc + xóa nhiều collection + Cloudinary) dễ
  // vượt 10s hard-kill của Netlify, cắt ngang không báo lỗi rõ ràng, để
  // lại tài khoản xóa dở dang. 9s (thấp hơn hard-kill 1s) để vẫn còn thời
  // gian serialize response lỗi về client nếu chạm ngưỡng.
  try {
    return await withTimeoutGuard(
      () => deleteAccountDataCore(uid),
      9_000,
      'Xóa tài khoản mất nhiều thời gian hơn dự kiến. Dữ liệu vẫn đang được xóa ở nền — vui lòng thử lại thao tác xóa tài khoản sau ít phút để hoàn tất.'
    )
  } catch (e) {
    // TimeoutError không phải instanceof HttpsError — convert tường minh,
    // nếu không withAuth.js sẽ trả generic 500 thay vì 504 deadline-exceeded
    // với message tiếng Việt cụ thể ở trên.
    if (e.code === 'deadline-exceeded') throw new HttpsError('deadline-exceeded', e.message)
    throw e
  }
})

async function deleteAccountDataCore(uid) {
  // ── 1. Thu thập public_id Cloudinary trước khi xóa docs ───────────
  const imagePublicIds = []

  try {
    const userSnap = await db.collection('users').doc(uid).get()
    if (userSnap.exists) {
      const avatarId = userSnap.data()?.avatarPublicId
      if (avatarId) imagePublicIds.push(avatarId)
    }
  } catch (e) {
    logWarn('deleteAccountData', uid, 'Không đọc được users doc cho Cloudinary cleanup', { error: e.message })
  }

  try {
    const clothingSnap = await db.collection('clothing_items')
      .where('userId', '==', uid)
      .select('imagePublicId')
      .get()
    clothingSnap.forEach(d => {
      const pid = d.data().imagePublicId
      if (pid) imagePublicIds.push(pid)
    })
  } catch (e) {
    logWarn('deleteAccountData', uid, 'Không đọc được clothing_items cho Cloudinary cleanup', { error: e.message })
  }

  // ── 2. Xóa mọi collection song song ─────────────────────────────────
  // Trước đây tuần tự từng collection (11 round-trip Firestore nối tiếp).
  // Các collection này độc lập với nhau — không có ràng buộc thứ tự nghiệp
  // vụ giữa việc xóa clothing_items trước hay outfits trước — nên chạy
  // song song an toàn, giảm đáng kể tổng thời gian.
  const deleteTasks = [
    ...USER_ID_COLLECTIONS.map(col => deleteCollectionByField(col, 'userId', uid)),
    ...UID_COLLECTIONS.map(col => deleteCollectionByField(col, 'uid', uid)),
    deleteHavyQuota(uid),
  ]
  const deleteOutcomes = await Promise.all(deleteTasks)
  const results = {}
  deleteOutcomes.forEach(({ col, count }) => { results[col] = count })

  // ── 3. Xóa user doc ───────────────────────────────────────────────
  try {
    await db.collection('users').doc(uid).delete()
    results.users = 1
  } catch (e) {
    logError('deleteAccountData', uid, 'Lỗi xóa users doc', { error: e.message })
    results.users = -1
  }

  // ── 4. Xóa ảnh Cloudinary (non-blocking) ─────────────────────────
  if (imagePublicIds.length > 0) {
    try {
      await deleteImages(imagePublicIds)
      logInfo('deleteAccountData', uid, `Đã xóa ${imagePublicIds.length} ảnh Cloudinary`)
      results.cloudinary = imagePublicIds.length
    } catch (e) {
      logWarn('deleteAccountData', uid, 'Cloudinary cleanup thất bại (không chặn flow)', { error: e.message })
      results.cloudinary = -1
    }
  }

  logInfo('deleteAccountData', uid, 'Xóa tài khoản hoàn tất', results)
  return { success: true, deleted: results }
}

const { toNetlifyHandler } = require('./lib/netlifyAdapter')
exports.handler = toNetlifyHandler(vercelHandler)
