'use strict'

/**
 * bootstrapUserDoc — Tạo (hoặc vá field thiếu) users/{uid} ngay sau khi
 * đăng ký / đăng nhập lần đầu.
 *
 * TẠI SAO CẦN FUNCTION NÀY:
 * firestore.rules chặn client tự ghi 'credits' / 'isPremium' (và các field
 * premium khác) vào users/{uid} — kể cả set = 0 / false lúc tạo mới
 * (xem noWriteCreditFields() / noWritePremiumFields() trong firestore.rules).
 * Trước đây (bản Firebase Cloud Functions) có onUserCreated.js — Auth
 * trigger, chạy bằng Admin SDK nên bypass được rules — làm việc này.
 * Netlify Functions không có Auth trigger tương đương, nên cần 1 endpoint
 * HTTP gọi tay ngay sau createUserWithEmailAndPassword / signInWithPopup.
 *
 * Idempotent: gọi nhiều lần an toàn — nếu doc đã có đủ field thì no-op.
 */

const { withAuth, HttpsError, admin } = require('./lib/withAuth')
const { toNetlifyHandler }            = require('./lib/netlifyAdapter')
const { logInfo }                     = require('./lib/logger')

const db = admin.firestore()

const handler = withAuth(async (request) => {
  const { uid, token } = request.auth
  const body = request.data || {}
  // name chỉ dùng khi tạo mới — không cho phép đổi tên user khác qua field này
  // vì userRef luôn là chính uid trong token đã verify, không nhận uid từ body.
  const name = typeof body.name === 'string' ? body.name.slice(0, 100) : ''

  const userRef = db.collection('users').doc(uid)

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef)

    if (!snap.exists) {
      tx.set(userRef, {
        email:     token.email || null,
        name:      name || token.name || (token.email ? token.email.split('@')[0] : 'User'),
        isPremium: false,
        credits:   0,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      })
      return { created: true }
    }

    // Doc đã tồn tại — chỉ vá field còn thiếu, không đụng credits/isPremium
    // đã có giá trị thật (tránh reset nhầm user đang có premium/credits).
    const data  = snap.data()
    const patch = {}
    if (data.credits == null)   patch.credits = 0
    if (data.isPremium == null) patch.isPremium = false
    if (!data.createdAt)        patch.createdAt = admin.firestore.FieldValue.serverTimestamp()

    if (Object.keys(patch).length > 0) {
      tx.set(userRef, patch, { merge: true })
      return { created: false, patched: true }
    }
    return { created: false, patched: false }
  })

  if (result.created || result.patched) {
    logInfo('bootstrapUserDoc', uid, result.created ? 'Tạo users doc mới' : 'Vá field thiếu')
  }

  return result
})

exports.handler = toNetlifyHandler(handler)
