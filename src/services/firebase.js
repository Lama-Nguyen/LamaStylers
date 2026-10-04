import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check'
import { getPerformance } from 'firebase/performance'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
}

if (!firebaseConfig.apiKey) {
  console.warn(
    '⚠️ Thiếu Firebase config. Copy .env.local.example thành .env.local ' +
    'và điền giá trị thật (Firebase Console > Project Settings > General > Your apps).'
  )
}

export const app = initializeApp(firebaseConfig)

export const auth = getAuth(app)

let db
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  })
} catch (e) {
  console.warn('Offline persistence không khả dụng trên trình duyệt này, dùng chế độ online-only:', e)
  // Nếu initializeFirestore đã đăng ký instance trước khi lỗi, gọi lại sẽ ném
  // "already initialized" — getFirestore() lấy lại instance sẵn có / tạo mới.
  db = getFirestore(app)
}
export { db }

export const googleProvider = new GoogleAuthProvider()

const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY
if (recaptchaSiteKey) {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true
    })
  } catch (e) {
    console.error('Khởi tạo App Check thất bại:', e)
  }
} else {
  console.warn(
    '⚠️ Thiếu VITE_RECAPTCHA_SITE_KEY — App Check chưa được kích hoạt. ' +
    'Nếu bạn đã BẬT "Enforce" App Check cho Auth/Firestore trong Firebase Console ' +
    'thì app sẽ bị chặn hoàn toàn khi thiếu key này — hãy set biến trên Netlify hoặc tắt Enforce.'
  )
}

if (import.meta.env.PROD) {
  try {
    getPerformance(app)
  } catch (e) {
    console.error('Khởi tạo Performance Monitoring thất bại:', e)
  }
}
