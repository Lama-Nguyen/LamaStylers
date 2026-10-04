import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  getAdditionalUserInfo,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  deleteUser,
  sendPasswordResetEmail,
  sendEmailVerification,
  EmailAuthProvider,
  GoogleAuthProvider,
} from 'firebase/auth'
import {
  doc,
  getDoc,
  setDoc,
} from 'firebase/firestore'

import { auth, db } from './firebase'
import { callApi } from './callApi'
import { trackSignup, trackLogin } from './analyticsService'
import { clearAllCache } from './offlineCache'

const googleProvider = new GoogleAuthProvider()

export const AUTH_ERROR_MESSAGES = {
  'auth/email-already-in-use': 'Email này đã được đăng ký',
  'auth/invalid-email': 'Email không hợp lệ',
  'auth/weak-password': 'Mật khẩu phải có ít nhất 6 ký tự',
  'auth/user-not-found': 'Tài khoản không tồn tại',
  'auth/wrong-password': 'Mật khẩu sai',
  'auth/too-many-requests': 'Thử lại quá nhiều lần, hãy chờ vài phút',
  'auth/operation-not-allowed': 'Tính năng này đã bị tắt',
  'permission-denied': 'Không có quyền lưu dữ liệu tài khoản. Vui lòng thử lại hoặc liên hệ hỗ trợ.',
  'auth/google-no-password': 'Tài khoản Google không thể đổi mật khẩu qua ứng dụng',
  'auth/missing-password': 'Vui lòng nhập mật khẩu để xác nhận',
  // Firebase (Email Enumeration Protection, mặc định bật) trả mã này thay cho
  // user-not-found / wrong-password khi sai email hoặc mật khẩu.
  'auth/invalid-credential': 'Email hoặc mật khẩu không đúng',
  'auth/invalid-login-credentials': 'Email hoặc mật khẩu không đúng',
  'auth/user-disabled': 'Tài khoản này đã bị vô hiệu hoá. Vui lòng liên hệ hỗ trợ.',
  'auth/network-request-failed': 'Không có kết nối mạng. Kiểm tra internet rồi thử lại.',
  'auth/popup-closed-by-user': 'Bạn đã đóng cửa sổ đăng nhập Google.',
  'auth/cancelled-popup-request': 'Đang có một cửa sổ đăng nhập khác. Vui lòng thử lại.',
  'auth/popup-blocked': 'Trình duyệt đã chặn cửa sổ đăng nhập Google. Hãy cho phép popup rồi thử lại (nếu đang mở trong Zalo/Facebook, hãy mở bằng Chrome/Safari).',
  'auth/unauthorized-domain': 'Tên miền này chưa được cấp phép đăng nhập. Vui lòng liên hệ hỗ trợ.',
  'auth/account-exists-with-different-credential': 'Email này đã đăng ký bằng cách khác. Hãy đăng nhập bằng email/mật khẩu.',
  'auth/requires-recent-login': 'Vì lý do bảo mật, vui lòng đăng nhập lại rồi thử tiếp.',
  'auth/internal-error': 'Lỗi hệ thống đăng nhập. Vui lòng thử lại sau.',
  'auth/missing-email': 'Vui lòng nhập email',
}

/**
 * ensureUserDoc — idempotent: cập nhật email/name trong users/{uid}.
 *
 * QUAN TRỌNG: KHÔNG được set credits/isPremium/createdAt ở đây —
 * firestore.rules chặn client ghi các field này (noWriteCreditFields() /
 * noWritePremiumFields()), kể cả set = 0/false lúc tạo mới. Việc tạo
 * field server-owned này do bootstrapUserDoc.js (Admin SDK) đảm nhận —
 * gọi riêng trong register()/login(), không gộp vào setDoc này.
 */
export async function ensureUserDoc(user, { name } = {}) {
  if (!user?.uid) return
  const userRef = doc(db, 'users', user.uid)
  const existing = await getDoc(userRef)
  const data = existing.exists() ? existing.data() : {}

  const patch = {
    email: user.email || data.email || null,
    name: name || user.displayName || data.name || '',
  }

  await setDoc(userRef, patch, { merge: true })
}

// bootstrapUserDoc là Netlify Function (Admin SDK) tạo field server-owned
// (credits/isPremium/createdAt). callApi() có retry 3 lần × timeout 15s/lần
// — nếu function này lỗi/treo (vd thiếu FIREBASE_SERVICE_ACCOUNT trên
// production), await trực tiếp trong register()/login()/loginWithGoogle()
// có thể "treo" 30-45s TRƯỚC KHI trả quyền điều khiển lại cho AuthPage,
// khiến nút đăng nhập đứng ở "Đang xử lý..." rất lâu dù Firebase Auth đã
// đăng nhập thành công từ lâu. Gọi không-chờ (fire-and-forget) ở đây: lỗi
// chỉ log cảnh báo, không chặn luồng đăng nhập — bootstrapUserDoc idempotent
// nên lần login kế tiếp (hoặc mọi lần AuthProvider gọi lại) sẽ tự retry.
function bootstrapUserDocInBackground(payload) {
  callApi('bootstrapUserDoc', payload).catch(e =>
    console.warn('bootstrapUserDoc (background) lỗi — sẽ tự thử lại ở lần đăng nhập sau:', e.message)
  )
}

export const register = async (email, password, name) => {
  const cred = await createUserWithEmailAndPassword(auth, email, password)
  await ensureUserDoc(cred.user, { name })
  bootstrapUserDocInBackground({ name })
  // Gửi email xác minh (không chặn luồng, không bắt buộc xác minh để dùng app)
  sendEmailVerification(cred.user).catch(e =>
    console.warn('sendEmailVerification lỗi (không chặn):', e.code || e.message)
  )
  trackSignup('email')
  return cred.user
}

export const login = async (email, password) => {
  const cred = await signInWithEmailAndPassword(auth, email, password)
  await ensureUserDoc(cred.user)
  bootstrapUserDocInBackground({})
  trackLogin('email')
  return cred.user
}

export const loginWithGoogle = async () => {
  const cred = await signInWithPopup(auth, googleProvider)
  await ensureUserDoc(cred.user)
  bootstrapUserDocInBackground({})
  if (getAdditionalUserInfo(cred)?.isNewUser) {
    trackSignup('google')
  } else {
    trackLogin('google')
  }
  return cred.user
}

// Quên mật khẩu — Firebase luôn trả thành công kể cả khi email không tồn tại
// (Email Enumeration Protection), nên UI chỉ nên hiển thị thông báo chung.
export const resetPassword = async (email) => {
  const clean = (email || '').trim()
  if (!clean) {
    const err = new Error('Vui lòng nhập email')
    err.code = 'auth/missing-email'
    throw err
  }
  await sendPasswordResetEmail(auth, clean)
}

export const logout = async () => {
  const uid = auth.currentUser?.uid
  await auth.signOut()
  // Dọn cache offline (IndexedDB) — tránh dữ liệu người dùng cũ tồn đọng
  // trên thiết bị dùng chung sau khi đăng xuất.
  if (uid) clearAllCache(uid).catch(() => {})
}

export const changePassword = async (currentPassword, newPassword) => {
  const user = auth.currentUser
  const providerId = user.providerData[0]?.providerId
  if (providerId === 'google.com') {
    const err = new Error('Tài khoản Google không thể đổi mật khẩu qua ứng dụng')
    err.code = 'auth/google-no-password'
    throw err
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword)
  await reauthenticateWithCredential(user, credential)
  await updatePassword(user, newPassword)
}

export const deleteAccount = async (password) => {
  const user = auth.currentUser
  const providerId = user.providerData[0]?.providerId

  if (providerId === 'google.com') {
    await reauthenticateWithPopup(user, googleProvider)
  } else {
    if (!password) {
      const err = new Error('Vui lòng nhập mật khẩu để xác nhận')
      err.code = 'auth/missing-password'
      throw err
    }
    const credential = EmailAuthProvider.credential(user.email, password)
    await reauthenticateWithCredential(user, credential)
  }

  // Lấy token trước khi gọi cascade — cần Bearer token hợp lệ cho callApi.
  const idToken = await user.getIdToken()
  const uid = user.uid

  // Server cascade (Admin SDK — bypass Firestore rules):
  // xóa clothing_items, outfits, favorites, notifications, feedbacks,
  // transactions, rate_limits, generation_locks, havy_quota, pending_uploads,
  // users doc, + ảnh Cloudinary
  // Idempotent (xoá cái không tồn tại là no-op) nên retry mặc định vẫn an toàn.
  //
  // Chạy TRƯỚC khi xóa Auth account — trước đây làm ngược lại (Auth trước)
  // với lý do tránh "tài khoản còn sống nhưng dữ liệu đã xóa sạch". Nhưng
  // thứ tự đó tạo ra kịch bản tệ hơn: nếu cascade fail giữa chừng (mất mạng,
  // lỗi server tạm thời — không chỉ riêng timeout), Auth đã mất vĩnh viễn
  // (không thể undo) trong khi Firestore/Cloudinary data sót lại orphan mà
  // KHÔNG CÓ CÁCH NÀO user tự dọn được nữa, vì họ không đăng nhập lại được
  // để trigger lại API. Với thứ tự này: nếu cascade fail, user vẫn đăng
  // nhập lại được để thử lại (cascade đã idempotent). Nếu deleteUser() ở
  // dưới tự nó fail, cascade đã chạy xong — chỉ cần retry đúng bước đó,
  // không mất dữ liệu nào oan.
  await callApi('deleteAccountData', {}, { idTokenOverride: idToken })

  // Dọn cache offline (IndexedDB) — tài khoản sắp xoá, không nên còn dữ liệu
  // nào của họ tồn đọng trên thiết bị.
  clearAllCache(uid).catch(() => {})

  // Xóa Firebase Auth account SAU CÙNG — điểm "không thể quay lại" của luồng
  // này giờ chỉ còn ở đây, sau khi mọi dữ liệu đã dọn xong thành công.
  await deleteUser(user)
}

export const fetchProfileOnce = async (uid) => {
  const snap = await getDoc(doc(db, 'users', uid))
  return snap.exists() ? snap.data() : null
}
