'use strict'

/**
 * grantBonusGeneration — Cộng lượt generate sau khi xem quảng cáo
 *
 * Giới hạn chống spam: tối đa MAX_BONUS_PER_DAY lần/ngày/user (đếm chung
 * cho mọi action, không tách riêng theo action — 1 người chỉ được thưởng
 * tối đa 3 lần/ngày dù có xem QC cho nhiều tính năng khác nhau).
 * Server kiểm tra và ghi vào Firestore — client KHÔNG tự cộng localStorage.
 */

const { withAuth, HttpsError, admin } = require('./lib/withAuth')
const { toNetlifyHandler }            = require('./lib/netlifyAdapter')
const { logInfo, logWarn }            = require('./lib/logger')
const { getVietnamDateKey }           = require('./lib/rateLimits')
const { RATE_LIMITS }                 = require('./lib/constants')

const db = admin.firestore()

const BONUS_AMOUNT      = 2
const MAX_BONUS_PER_DAY = 3

// Chỉ cho phép thưởng cho action nào có trong RATE_LIMITS (constants.js) —
// tránh client gửi 1 action tuỳ ý rồi vô tình tạo/giảm nhầm 1 doc rate_limits
// không hề được checkAndConsumeRateLimit() nào đọc tới.
const ALLOWED_BONUS_ACTIONS = Object.keys(RATE_LIMITS)

const handler = withAuth(async (request) => {
  const { uid } = request.auth
  const action  = (typeof request.data?.action === 'string' && request.data.action.trim())
    ? request.data.action.trim().toUpperCase()
    : 'GENERATE_OUTFITS'  // mặc định giữ hành vi cũ nếu client không gửi action

  if (!ALLOWED_BONUS_ACTIONS.includes(action)) {
    throw new HttpsError('invalid-argument', `Action "${action}" không hỗ trợ thưởng quảng cáo`)
  }

  // Dùng cùng dateKey với rateLimits.js (Vietnam timezone)
  const today    = getVietnamDateKey()
  const bonusRef = db.collection('bonus_grants').doc(`${uid}_${today}`)

  const result = await db.runTransaction(async (tx) => {
    const snap  = await tx.get(bonusRef)
    const count = snap.exists ? (snap.data().count || 0) : 0

    if (count >= MAX_BONUS_PER_DAY) {
      return { granted: false, count, limit: MAX_BONUS_PER_DAY }
    }

    // Dùng đúng field `used` như rateLimits.js checkAndConsumeRateLimit
    const rateLimitRef = db.collection('rate_limits').doc(`${uid}_${action}_${today}`)
    const rateSnap     = await tx.get(rateLimitRef)

    const currentUsed  = rateSnap.exists ? (rateSnap.data().used || 0) : 0
    const newUsed      = Math.max(0, currentUsed - BONUS_AMOUNT)

    tx.set(rateLimitRef, { used: newUsed, userId: uid, updatedAt: new Date() }, { merge: true })
    tx.set(bonusRef, { count: count + 1, uid, date: today, updatedAt: new Date() }, { merge: true })

    return { granted: true, action, bonusAmount: BONUS_AMOUNT, bonusRoundsToday: count + 1, limit: MAX_BONUS_PER_DAY }
  })

  if (!result.granted) {
    logWarn('grantBonusGeneration', uid, 'Đã hết lượt thưởng hôm nay', { count: result.count })
    throw new HttpsError('resource-exhausted',
      `Bạn đã nhận tối đa ${MAX_BONUS_PER_DAY} lượt thưởng hôm nay. Quay lại vào ngày mai nhé!`
    )
  }

  logInfo('grantBonusGeneration', uid, 'Bonus granted', result)
  return result
})

exports.handler = toNetlifyHandler(handler)
