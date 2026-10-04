'use strict'
const { withAuth, admin } = require('./lib/withAuth')
const { toNetlifyHandler } = require('./lib/netlifyAdapter')
const db = admin.firestore()

const handler = withAuth(async (request) => {
  const { uid } = request.auth
  const limit = Math.min(50, Math.max(1, parseInt(request.data.limit) || 15))
  // Cursor-based thay vì page number — .offset() vẫn tính phí đọc toàn bộ
  // N document bị skip trước khi trả kết quả (không giống SQL OFFSET), tốn
  // read quota tỷ lệ page*limit thay vì limit trên Firebase Spark free-tier
  // (cùng bug đã fix ở getWardrobe.js/E14). Client truyền lại createdAt
  // (dạng millis) của notification cuối cùng đã nhận để lấy trang kế tiếp;
  // bỏ trống để lấy trang đầu.
  const lastCreatedAtMs = request.data.lastCreatedAt != null
    ? Number(request.data.lastCreatedAt)
    : null

  const base = db.collection('notifications').where('userId', '==', uid)

  let notifQuery = base.orderBy('createdAt', 'desc')
  if (Number.isFinite(lastCreatedAtMs)) {
    notifQuery = notifQuery.startAfter(admin.firestore.Timestamp.fromMillis(lastCreatedAtMs))
  }
  notifQuery = notifQuery.limit(limit)

  const [countSnap, docsSnap] = await Promise.all([
    base.count().get(),
    notifQuery.get(),
  ])

  const total = countSnap.data().count
  const notifications = docsSnap.docs.map(d => ({ id: d.id, ...d.data() }))
  const lastItem = notifications[notifications.length - 1]

  return {
    notifications,
    pagination: {
      limit,
      total,
      hasNext: notifications.length === limit,
      nextCursor: lastItem?.createdAt?.toMillis?.() ?? null,
    },
  }
})
exports.handler = toNetlifyHandler(handler)
