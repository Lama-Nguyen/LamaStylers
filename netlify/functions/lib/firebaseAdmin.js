const admin = require('firebase-admin')

if (!admin.apps.length) {

  // Netlify/AWS Lambda giới hạn TỔNG dung lượng env vars ~4KB. Service account
  // JSON đầy đủ (~2.3KB) dễ làm vượt giới hạn → deploy fail. Hỗ trợ 3 cách:
  //  (1) 3 biến rời FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY (gọn nhất)
  //  (2) FIREBASE_SERVICE_ACCOUNT dạng JSON nguyên văn
  //  (3) FIREBASE_SERVICE_ACCOUNT dạng base64 của JSON
  let serviceAccount
  const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT

  if (FIREBASE_PROJECT_ID && FIREBASE_CLIENT_EMAIL && FIREBASE_PRIVATE_KEY) {
    serviceAccount = {
      project_id:   FIREBASE_PROJECT_ID,
      client_email: FIREBASE_CLIENT_EMAIL,
      // Dashboard có thể lưu \n dạng ký tự literal → đổi về xuống dòng thật
      private_key:  FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    }
  } else {
    if (!serviceAccountJson) {
      throw new Error(
        'Thiếu credential Firebase Admin: cần FIREBASE_SERVICE_ACCOUNT, hoặc bộ 3 biến ' +
        'FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY. Xem DEPLOY.md.'
      )
    }
    const raw = serviceAccountJson.trim().startsWith('{')
      ? serviceAccountJson
      : Buffer.from(serviceAccountJson, 'base64').toString('utf8')
    try {
      serviceAccount = JSON.parse(raw)
    } catch (e) {
      throw new Error(
        'Biến môi trường FIREBASE_SERVICE_ACCOUNT không phải JSON (hoặc base64 của JSON) hợp lệ — ' +
        'kiểm tra lại bạn đã paste ĐÚNG NGUYÊN VĂN nội dung file .json tải từ Firebase Console.'
      )
    }
  }

  // JSON.parse ở trên chỉ bắt được lỗi CÚ PHÁP JSON sai (thiếu ngoặc, thiếu
  // dấu phẩy...). Nếu private_key bị mất/escape sai \n theo cách JSON vẫn
  // hợp lệ cú pháp — rủi ro thực tế khi dashboard tự động convert \n literal
  // thành newline thật lúc paste vào ô textarea — admin.credential.cert()
  // throw ở bước NÀY, và trước đây không có try/catch nào bọc, ném thẳng
  // lỗi gốc khó hiểu từ Firebase SDK (ví dụ "Failed to parse private key")
  // ra ngoài thay vì gợi ý rõ ràng đúng nguyên nhân.
  try {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),

      storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    })
  } catch (e) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT là JSON hợp lệ nhưng Admin SDK không khởi ' +
      'tạo được (thường do private_key bị hỏng format khi copy-paste — ' +
      'kiểm tra field "private_key" vẫn còn nguyên các ký tự "\\n" dạng ' +
      'escape, không bị dashboard tự động chuyển thành xuống dòng thật). ' +
      `Lỗi gốc: ${e.message}`
    )
  }
}

module.exports = admin
