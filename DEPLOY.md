# Deploy — Lama Stylers (Free Tier)

Kiến trúc: **Netlify Free + Firebase Spark + Cloudinary Free + Gemini AI Studio**
Không yêu cầu thẻ tín dụng ở bất kỳ bước nào.

---

## Bước 1 — Firebase Project (5 phút)

1. [console.firebase.google.com](https://console.firebase.google.com) → Add project
2. Bật **Authentication** → Sign-in method → Email/Password + Google
3. Bật **Firestore Database** → Create database → region `asia-southeast1`
4. **KHÔNG bật**: Cloud Functions, Storage (dùng Cloudinary thay thế)
5. **KHÔNG cần Blaze plan** — Spark (free) là đủ

User document `users/{uid}` được tạo tự động từ client sau khi đăng ký,
không cần Cloud Function hay trigger.

---

## Bước 2 — Firebase Config (2 phút)

Project Settings → Your apps → Web (`</>`) → Register → copy `firebaseConfig`

---

## Bước 3 — Cloudinary (3 phút)

1. Đăng ký tại [cloudinary.com](https://cloudinary.com) (không cần thẻ)
2. Dashboard → lấy **Cloud Name**, **API Key**, **API Secret**
3. Free tier: 25 GB storage + 25 GB bandwidth/tháng

---

## Bước 4 — Gemini API Key (2 phút)

1. [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → Create API key
2. Không cần thanh toán — Free tier: 15 req/phút, 1500 req/ngày

---

## Bước 5 — Netlify Site (3 phút)

1. [app.netlify.com](https://app.netlify.com) → Add new site → Import from GitHub
2. Branch: `main` — `netlify.toml` tự động cấu hình build + functions
3. Build command: `npm run build` | Publish: `dist` | Functions: `netlify/functions`

---

## Bước 6 — Environment Variables trên Netlify (10 phút)

**Site settings → Environment variables → Add variable**

### Bắt buộc
| Variable | Lấy từ đâu |
|----------|------------|
| `GEMINI_API_KEY` | AI Studio → API Keys |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase Console → Project Settings → Service accounts → Generate new private key → copy toàn bộ JSON |
| `ALLOWED_ORIGINS` | `https://<ten-site>.netlify.app` |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary Dashboard |
| `CLOUDINARY_API_KEY` | Cloudinary Dashboard |
| `CLOUDINARY_API_SECRET` | Cloudinary Dashboard |

### Tùy chọn
| Variable | Dùng cho |
|----------|----------|
| `OPENROUTER_API_KEY` | AI fallback cho generateOutfits |
| `XTROUTER_API_KEY` | Mistral fallback |
| `GEMINI_PRO_API_KEY` | Model Gemini 2.5 Pro riêng cho user Premium (chất lượng cao hơn). **Thiếu key này không lỗi** — chain tự fallback xuống `gemini-2.5-flash` (dùng chung `GEMINI_API_KEY` với Free), nghĩa là Premium sẽ dùng chung model với Free một cách âm thầm cho tới khi set key này. Lấy tại AI Studio như `GEMINI_API_KEY`, dùng project/key riêng nếu muốn tách quota. |
| `SEPAY_WEBHOOK_SECRET` | Webhook payment xác thực HMAC |
| `SEPAY_EXPECTED_ACCOUNT` | Số tài khoản ngân hàng nhận thanh toán — defense-in-depth nếu SePay dùng chung 1 webhook cho nhiều tài khoản. **Không set = không enforce** (chỉ dựa vào HMAC + IP allowlist như trước), không bắt buộc nhưng khuyến nghị set nếu merchant có nhiều tài khoản chung SePay. |
| `FAL_API_KEY` | Tính năng remove background (Premium) |
| `CLEANUP_SECRET` | Cloudflare Workers Cron — xem Bước 7 |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | Thông báo Telegram |
| `SENTRY_DSN_SERVER` | Error monitoring |
| `FIREBASE_STORAGE_BUCKET` | Bucket Cloud Storage backend (khác `VITE_FIREBASE_STORAGE_BUCKET` ở build-time) |
| `RESEND_API_KEY` + `EMAIL_FROM` | Gửi email (sendOutfitCreatedEmail) — thiếu thì function này fail runtime, không ảnh hưởng các tính năng khác |
| `GIFT_CODES_JSON` | Danh sách mã quà tặng hợp lệ (JSON) cho redeemGiftCode |
| `GIFT_CODES_ALLOW_DEV` | Bật mã dev/test cho redeemGiftCode — để trống/`false` ở production |

### Build-time (VITE_) — phải set ở "Build environment variables", không phải Functions
| Variable | Dùng cho |
|----------|----------|
| `VITE_FIREBASE_API_KEY` | Firebase Console → Project Settings → General → SDK config |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Console → Project Settings → General → SDK config |
| `VITE_FIREBASE_PROJECT_ID` | Firebase Console → Project Settings → General → SDK config |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase Console → Project Settings → General → SDK config |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase Console → Project Settings → General → SDK config |
| `VITE_FIREBASE_APP_ID` | Firebase Console → Project Settings → General → SDK config |
| `VITE_FIREBASE_MEASUREMENT_ID` | Firebase Console → Project Settings → General → SDK config (Analytics) |
| `VITE_RECAPTCHA_SITE_KEY` | Firebase App Check / reCAPTCHA |
| `VITE_NETLIFY_API_BASE` | Base URL gọi Netlify Functions từ frontend (thường để trống nếu cùng domain) |
| `VITE_SENTRY_DSN_FRONTEND` | Error monitoring phía client |
| `VITE_ADSENSE_PUBLISHER_ID` | Google AdSense publisher ID (`ca-pub-XXXX`) |
| `VITE_ADSENSE_REWARDED_SLOT` | ID ad unit loại "Rewarded" |
| `VITE_ADSENSE_TEST_MODE` | `true` khi staging, `false` khi production |

---

## Bước 7 — Cron dọn dẹp (khuyên dùng GitHub Actions, Cloudflare là phương án thay thế)

> **Cách đơn giản nhất:** workflow `.github/workflows/cleanup-cron.yml` đã có sẵn. Chỉ cần thêm 2 GitHub Secrets
> `SITE_URL` và `CLEANUP_SECRET`. Không cần làm phần Cloudflare bên dưới (đừng chạy cả hai).

### (Phương án thay thế) Cloudflare Workers Cron

Thay thế Netlify Scheduled Functions (Pro-only).
Dọn dẹp Firestore hàng đêm: rate_limits, havy_quota, processed_webhooks, transactions.

```bash
# 1. Tạo secret ngẫu nhiên (lưu lại để dùng ở bước sau)
openssl rand -hex 16

# 2. Set CLEANUP_SECRET trên Netlify (cùng giá trị vừa tạo)
# Netlify Dashboard → Environment variables → CLEANUP_SECRET

# 3. Deploy CF Worker
cd cf-workers
npm install -g wrangler
wrangler login
wrangler secret put CLEANUP_SECRET     # nhập giá trị từ bước 1

# Sửa NETLIFY_SITE_URL trong wrangler.toml trước khi deploy
wrangler deploy

# Kiểm tra log
wrangler tail
```

---

## Bước 8 — `.env.local` cho local dev

```bash
cp .env.local.example .env.local
# Điền các giá trị từ các bước trên
npm run dev
# Truy cập http://localhost:8888 (netlify dev) để test functions
```

---

## Kiểm tra sau deploy

```bash
# Health check — phải trả { status: "ok" }
curl https://<site>.netlify.app/api/health

# Test generateOutfits — phải có outfits[] trong response (KHÔNG có jobId)
# Log vào app → thêm ≥2 món đồ → bấm "Tạo outfit"
```

---

## Giới hạn Free Tier

| Dịch vụ | Giới hạn |
|---------|----------|
| Netlify Functions | 125k invocations/tháng, timeout 10s |
| Firebase Firestore | 50k reads, 20k writes/ngày |
| Cloudinary | 25 GB storage, 25 GB bandwidth/tháng |
| Gemini API | 15 req/phút, 1500 req/ngày |


---

## ✅ Checklist Bắt Buộc Trước Khi Public

### 1. Deploy Firestore Security Rules + Indexes
```bash
# Cài Firebase CLI (nếu chưa có)
npm install -g firebase-tools
firebase login

# Init project (chỉ lần đầu)
firebase init firestore
# → chọn project hiện tại, dùng file firestore.rules + firestore.indexes.json đã có

# Deploy CẢ rules lẫn indexes — thiếu bước indexes sẽ không gây lỗi ngay lúc
# deploy, chỉ lộ ra khi 1 query where+orderBy thật chạy và thiếu đúng
# composite index cần thiết (failed-precondition), khó debug hơn nhiều so
# với biết trước cần deploy đủ cả 2.
firebase deploy --only firestore

# Verify trên Console: Firestore → Rules → Rules Playground
# Thử: đọc users/{uid-khác} → phải bị DENIED
# Thử: ghi isPremium=true vào users/{uid} → phải bị DENIED
# Verify indexes: Firestore → Indexes → mọi index phải ở trạng thái "Enabled"
# (không phải "Building") trước khi coi bước này xong.
```

### 2. Kiểm tra SePay Webhook
```bash
# Test HMAC (thay YOUR_SECRET bằng SEPAY_WEBHOOK_SECRET thật)
curl -X POST https://<site>.netlify.app/.netlify/functions/sepayWebhook \
  -H "Content-Type: application/json" \
  -H "x-sepay-signature: invalid_sig" \
  -d '{"content":"test"}' 
# Expected: 401 Invalid signature ✓

# Idempotency test: gửi cùng orderCode 2 lần
# Expected lần 2: 200 { reason: "already_processed" } ✓
```

### 3. ALLOWED_ORIGINS (production domain chính xác)
```bash
# Netlify Dashboard → Environment variables
ALLOWED_ORIGINS=https://lama-stylers.netlify.app  # ← đổi thành domain thật

# Sau khi set: redeploy bắt buộc
netlify deploy --prod
```

### 4. Health Check + Monitoring
```bash
# Kiểm tra health
curl https://<site>.netlify.app/.netlify/functions/health
# Expected: { "status": "ok", ... }

# Nếu status = "degraded" → Telegram bot sẽ tự alert
# Cần set: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID trong Netlify env vars
# Cần set: SENTRY_DSN_SERVER trong Netlify env vars
```

### 5. Privacy Policy + Terms
- Truy cập /privacy-policy và /terms-of-service → phải render đúng
- Đã đổi email liên hệ thành `lamepzaipro@gmail.com` trong:
  - `src/pages/PrivacyPolicyPage.jsx` (OWNER.email)
  - `src/pages/TermsOfServicePage.jsx` (OWNER.email)
- TODO: thêm địa chỉ thật nếu muốn đăng ký dịch vụ (line `address`)


---

## Checklist bổ sung trước khi deploy (từ đợt rà soát 01/10/2026)

1. **Giới hạn 4KB env vars của Netlify Functions.** Tổng dung lượng biến môi trường
   khả dụng cho functions bị giới hạn ~4KB (AWS Lambda). Để không bị vượt:
   - Thay `FIREBASE_SERVICE_ACCOUNT` (JSON ~2.3KB) bằng 3 biến rời:
     `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`
     (copy từ file JSON; giữ nguyên `\n` trong private_key). Hoặc dán base64 của JSON vào
     `FIREBASE_SERVICE_ACCOUNT`. Code `lib/firebaseAdmin.js` hỗ trợ cả 3 cách.
   - Các biến `VITE_*` chỉ cần lúc build: trong Netlify đặt scope **Builds** (bỏ **Functions**).
2. **Firebase Console → Authentication → Settings → Authorized domains:** thêm domain
   Netlify (`<site>.netlify.app` và domain riêng nếu có), nếu không Google login báo
   `auth/unauthorized-domain`.
3. **App Check:** nếu đã bật *Enforce* cho Auth/Firestore thì BẮT BUỘC set `VITE_RECAPTCHA_SITE_KEY`
   (và đăng ký domain trong reCAPTCHA v3); nếu chưa sẵn sàng, tắt Enforce.
4. **SePay webhook:** hỗ trợ cả 2 kiểu xác thực.
   - HMAC-SHA256 (khuyến nghị): set `SEPAY_WEBHOOK_SECRET`. Chữ ký tính trên
     `{X-SePay-Timestamp}.{raw_body}`, lệch quá 5 phút bị từ chối.
   - API Key: set `SEPAY_API_KEY` (SePay gửi `Authorization: Apikey <key>`).
   Sau khi deploy hãy gửi webhook thử từ dashboard SePay / chuyển khoản 1 gói nhỏ để kiểm tra.
5. **Gift code giới hạn lượt (tuỳ chọn):** trong `GIFT_CODES_JSON` thêm `"maxUses": 100`
   vào code muốn giới hạn tổng số lượt dùng. Không khai báo = không giới hạn.
6. **Firestore indexes:** chạy `firebase deploy --only firestore:indexes,firestore:rules`.
