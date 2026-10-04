'use strict'
const { withAuth, HttpsError, admin } = require('./lib/withAuth')
const { toNetlifyHandler }            = require('./lib/netlifyAdapter')
const db = admin.firestore()

const handler = withAuth(async (request) => {
  const { uid } = request.auth
  const limit = Math.min(100, Math.max(1, parseInt(request.data.limit) || 20))
  // Cursor-based thay vì page number — .offset() vẫn tính phí đọc toàn bộ
  // N document bị skip trước khi trả kết quả (không giống SQL OFFSET), tốn
  // read quota tỷ lệ page*limit thay vì limit trên Firebase Spark free-tier.
  // Client truyền lại createdAt (dạng millis) của item cuối cùng đã nhận ở
  // trang trước để lấy trang kế tiếp; bỏ trống để lấy trang đầu.
  const lastCreatedAtMs = request.data.lastCreatedAt != null
    ? Number(request.data.lastCreatedAt)
    : null

  const baseQuery = db.collection('clothing_items')
    .where('userId', '==', uid)
    .where('deletedAt', '==', null)

  let itemsQuery = baseQuery.orderBy('createdAt', 'desc')
  if (Number.isFinite(lastCreatedAtMs)) {
    itemsQuery = itemsQuery.startAfter(admin.firestore.Timestamp.fromMillis(lastCreatedAtMs))
  }
  itemsQuery = itemsQuery.limit(limit)

  const [countSnap, itemsSnap] = await Promise.all([
    baseQuery.count().get(),
    itemsQuery.get(),
  ])

  const total = countSnap.data().count
  const items = itemsSnap.docs.map(d => ({ id: d.id, ...d.data() }))
  const lastItem = items[items.length - 1]

  return {
    items,
    pagination: {
      limit,
      total,
      hasNext: items.length === limit,
      // Cursor để client truyền vào lastCreatedAt cho lần gọi kế tiếp
      nextCursor: lastItem?.createdAt?.toMillis?.() ?? null,
    },
  }
})
exports.handler = toNetlifyHandler(handler)
