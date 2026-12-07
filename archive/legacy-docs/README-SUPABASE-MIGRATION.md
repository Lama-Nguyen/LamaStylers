# Lama Stylers — Chuyển sang Supabase (gói migration)

Ngày: 2026-11-29
Từ: Firebase Auth + Firestore + Cloudinary (v2.2.9)
Sang: **Supabase Auth + Postgres + (giữ Cloudinary ở Phase 1)**
Yêu cầu: free 100%, không credit card, đăng nhập và lưu dữ liệu phải chạy ổn cho 100 user.

> Gói này là code + SQL thật, không phải chỉ kế hoạch. Đã soi code gốc trong ZIP để map đúng từng collection / function / field. Nhưng **chưa chạy build / test thật** (ZIP gốc không có `node_modules`, và chưa có project Supabase thật để test). Làm theo checklist ở cuối, test trên deploy preview trước khi mở cho user thật.

## 0. Tóm tắt — đổi gì, giữ gì

| Phần | Trước (Firebase) | Sau (Supabase) | Ghi chú |
|---|---|---|---|
| Đăng nhập | Firebase Auth, popup Google | Supabase Auth, redirect Google | Không còn popup bị chặn |
| Hồ sơ user | `users/{uid}` + `bootstrapUserDoc` gọi tay | `public.profiles`, trigger tự tạo khi Auth tạo user | Đăng nhập không còn bị chặn bởi tạo profile — sửa lỗi gốc |
| Tủ đồ / outfit / thông báo | Firestore, client ghi trực tiếp | Postgres, client ghi qua RLS | 1 bộ quyền SQL, không còn rules + index riêng |
| Ảnh | Cloudinary | **Phase 1: giữ Cloudinary.** Phase 2 tùy chọn: Supabase Storage | Đừng đổi ảnh cùng lúc với đổi Auth + DB |
| AI / thanh toán | 36 Netlify Functions + Firebase Admin | 36 Netlify Functions + Supabase service_role | Giữ nguyên logic AI, chỉ đổi cách verify token + đọc/ghi DB |
| Cron dọn dẹp | GitHub Actions / Cloudflare Worker | GitHub Actions (giữ nguyên) + thêm keep-alive Supabase | Xem mục Keep-alive |
| Frontend | React + Vite | React + Vite, không đổi | Chỉ đổi `src/services/*` và `src/hooks/useAuth.jsx` |

## 1. Cấu trúc gói này

```
supabase-migration/
  README.md                         ← file này
  .env.example.supabase             ← env cần set (frontend + Netlify)
  01_schema.sql                     ← chạy trong Supabase SQL Editor
  02_rls.sql                        ← chạy sau 01
  03_storage.sql                    ← Phase 2, tùy chọn, chạy sau 01+02
  04_embeddings.sql                 ← RAG hybrid (pgvector), chạy sau 01 — xem NANG-CAP-VERCEL-SUPABASE.md
  CHECKLIST.md                      ← tick từng bước trước khi public
  FUNCTION_MAP.md                   ← map 36 Netlify Functions: đổi thế nào
  FIELD_MAP.md                      ← map field camelCase → snake_case
  src/services/supabase.js          → src/services/supabase.js (mới)
  src/services/authService.supabase.js → src/services/authService.js (ghi đè)
  src/hooks/useAuth.supabase.jsx    → src/hooks/useAuth.jsx (ghi đè)
  src/services/wardrobeService.supabase.js → src/services/wardrobeService.js
  src/services/outfitService.supabase.js   → src/services/outfitService.js
  src/services/userService.supabase.js     → src/services/userService.js
  src/services/notificationService.supabase.js → src/services/notificationService.js
  src/services/apiKeyService.supabase.js   → src/services/apiKeyService.js
  src/services/callApi.supabase.js         → src/services/callApi.js
  netlify/functions/lib/supabaseAdmin.js   → netlify/functions/lib/supabaseAdmin.js (mới)
  netlify/functions/lib/withAuth.supabase.js → netlify/functions/lib/withAuth.js (ghi đè)
  netlify/functions/getAccountStatus.supabase.js → netlify/functions/getAccountStatus.js
  netlify/functions/bootstrapUserDoc.supabase.js → XÓA file cũ, file này chỉ để tương thích
  netlify/functions/deleteAccountData.supabase.js → netlify/functions/deleteAccountData.js
  scripts/export-firestore-to-supabase.mjs  ← export Firestore → JSON (chạy 1 lần)
  .github/workflows/supabase-keepalive.yml  → .github/workflows/supabase-keepalive.yml
```

## 2. Làm theo thứ tự — 6 bước

### Bước 1 — Tạo project Supabase Free (15 phút, không thẻ)

1. Vào [supabase.com](https://supabase.com) → Sign in bằng GitHub → New project.
2. Name: `lama-stylers`, Database password: tạo mật khẩu mạnh, lưu vào password manager (không gửi ai, không commit).
3. Region: chọn gần nhất với user (Singapore `ap-southeast-1`).
4. Plan: **Free** — không nhập thẻ. Free: 500MB DB, 1GB Storage, 5GB egress, 50.000 MAU, 2 project.
5. Đợi project tạo xong (~2 phút). Vào Project Settings → API, copy:
   - `Project URL` → `VITE_SUPABASE_URL` / `SUPABASE_URL`
   - `anon public` key → `VITE_SUPABASE_ANON_KEY` / `SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (chỉ ở Netlify, **không** đưa vào frontend, **không** commit)

### Bước 2 — Chạy SQL (10 phút)

Supabase Dashboard → SQL Editor → New query, chạy theo thứ tự:

1. Dán toàn bộ `01_schema.sql` → Run. Phải thấy `Success. No rows returned`.
2. Dán toàn bộ `02_rls.sql` → Run.
3. **Chưa chạy `03_storage.sql`** — chỉ chạy khi làm Phase 2 (bỏ Cloudinary).

Kiểm tra: Table Editor phải thấy các bảng `profiles`, `clothing_items`, `outfits`, `notifications`, `transactions`… Authentication → Users phải trống (chưa có user).

### Bước 3 — Bật Auth: Email + Google (10 phút)

1. Authentication → Providers → Email: bật, **tắt “Confirm email” lúc đầu** (giống bản Firebase cũ: không bắt buộc xác minh để dùng app). Bật lại sau khi test xong.
2. Authentication → Providers → Google: bật, nhập Client ID + Client Secret từ Google Cloud Console (giống như đã làm cho Firebase — dùng lại cùng OAuth client, chỉ đổi Authorized redirect URI).
3. Authentication → URL Configuration:
   - Site URL: `https://<site>.netlify.app`
   - Redirect URLs, thêm:
     - `https://<site>.netlify.app/**`
     - `http://localhost:5173/**`
     - `https://<project-ref>.supabase.co/auth/v1/callback`
4. Test ngay: vào Supabase Dashboard → Authentication → Add user (tạo 1 user test bằng email), rồi đăng nhập thử ở app sau Bước 4.

### Bước 4 — Đổi code (1–2 giờ)

1. Backup repo hiện tại: `git checkout -b supabase-migration` (làm trên branch mới, không làm trực tiếp trên main).
2. Cài package:
   ```bash
   npm install @supabase/supabase-js
   # Giữ firebase lại trong 2 tuần song song, rồi mới: npm uninstall firebase firebase-admin
   ```
3. Copy file trong gói này vào đúng vị trí (xem bảng ở mục 1). File `.supabase.js` đổi tên bỏ hậu tố `.supabase` khi copy vào `src/` / `netlify/functions/`.
4. Đổi các file còn lại theo `FIELD_MAP.md` và `FUNCTION_MAP.md`:
   - `src/pages/AuthPage.jsx`: đổi `getAuthErrorMessage` (đã có trong authService mới), bỏ `setRememberMe` (Supabase tự lưu session), đổi nút Google sang redirect (đã làm trong authService mới, AuthPage chỉ cần gọi `loginWithGoogle()` và không chờ return user).
   - `src/pages/SettingsPage.jsx`, `src/pages/StyleAnalysisPage.jsx`: đổi `profile.isPremium` → `profile.is_premium`, `profile.credits` → `profile.credits` (giữ nguyên tên), `profile.premiumExpiry` → `profile.premium_expiry`, `profile.bodyMeasurements` → `profile.body_measurements`, `profile.avatarUrl` → `profile.avatar_url`.
   - `src/services/lastActiveService.js`, `mbBankService.js`, `creditReceipt.js`, `giftCodeReceipt.js`: đổi sang `supabase.from('profiles')` theo mẫu trong `userService.supabase.js`. Riêng `creditReceipt` / `giftCodeReceipt`: đổi `Timestamp.fromMillis` → `new Date(ms).toISOString()`.
   - `src/services/analyticsService.js`: không dùng Firebase, giữ nguyên (chỉ gọi trackEvent).
5. Set env:
   - Local: copy `.env.example.supabase` → `.env.local`, điền URL + anon key.
   - Netlify: Site settings → Environment variables, set 5 biến (xem `.env.example.supabase`), **xóa** `FIREBASE_SERVICE_ACCOUNT` / `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` / `VITE_FIREBASE_*` sau khi đã test xong, redeploy.
6. Chạy local:
   ```bash
   npm run build
   npm run dev
   ```
   Build phải pass. Mở `http://localhost:5173`, đăng ký 1 tài khoản mới bằng email, rồi đăng nhập lại bằng Google.

### Bước 5 — Migrate dữ liệu (chỉ làm khi đã có user thật ở Firebase)

**Đọc kỹ, vì đây là phần dễ mất dữ liệu nhất.**

1. **User Auth không migrate được mật khẩu.** Firebase không cho export password hash 1-1 sang Supabase.
   - User Google: đăng nhập lại bằng Google ở Supabase, email trùng → dữ liệu cũ map theo email.
   - User email/mật khẩu: gửi link reset mật khẩu Supabase 1 lần. Họ đặt mật khẩu mới, dữ liệu cũ hiện lại đầy đủ.
   - **Phải báo trước cho user:** “App đổi hệ thống đăng nhập, bạn đăng nhập lại 1 lần bằng Google hoặc đặt lại mật khẩu, dữ liệu tủ đồ không mất.”
2. Chạy `scripts/export-firestore-to-supabase.mjs` (xem comment trong file). Script export Firestore thành các file `firestore-*.json` local, không insert trực tiếp vào `profiles` (vì `profiles.id` phải là Supabase auth id, không phải Firebase uid).
3. Trong Supabase SQL Editor, tạo bảng tạm, import JSON, rồi chạy SQL map theo email (mẫu trong `scripts/` và CHECKLIST.md):
   ```sql
   -- Ví dụ: map profile cũ sang auth id mới theo email
   -- (chạy SAU khi user đã đăng nhập lần đầu ở Supabase)
   update public.profiles p
   set credits = m.credits, is_premium = m.is_premium,
       premium_expiry = m.premium_expiry, firestore_id = m.firestore_id
   from migration_users m
   where p.email = m.email;
   ```
4. Đối chiếu số lượng: `count(*)` từng bảng Firestore vs Supabase phải bằng nhau. Sai 1 dòng cũng phải dừng lại kiểm tra, không public.
5. Xóa bảng tạm + cột `firestore_id` khi đã đối chiếu xong.

**Nếu chỉ có < 20 user thật và dữ liệu ít:** cách đơn giản hơn là không migrate dữ liệu cũ, mà báo user đăng ký lại và nhập lại đồ (chấp nhận mất dữ liệu cũ). Chỉ chọn cách này nếu bạn đã hỏi user và họ đồng ý. Không tự quyết mất dữ liệu của user.

### Bước 6 — Deploy + test + chạy song song 2 tuần

1. Push branch `supabase-migration` → tạo Pull Request → Netlify deploy preview.
2. Test trên deploy preview theo `CHECKLIST.md` (đăng ký, đăng nhập Google, lưu 1 món đồ, tạo 1 outfit, đổi avatar, đổi giới tính / số đo, nhận gift code, xóa tài khoản test).
3. Merge vào main → deploy production → test lại trên domain thật.
4. **Giữ Firebase chạy song song 2 tuần.** Trong 2 tuần này, nếu Supabase lỗi, quay lại Firebase bằng cách revert branch (code Firebase vẫn còn trong git history). Sau 2 tuần ổn định mới xóa Firebase project và gỡ `firebase` khỏi `package.json`.

## 3. Keep-alive — chống Supabase pause sau 7 ngày

Free project tự pause sau 7 ngày không hoạt động. Khắc phục free, không thẻ:

- File `.github/workflows/supabase-keepalive.yml` trong gói này: chạy 1 lần mỗi 5 ngày, gọi 1 query nhẹ (`select 1`) qua Supabase REST API bằng anon key.
- Cần thêm 2 GitHub Secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`.
- Nếu project pause rồi: vào Supabase Dashboard → Restore project, đợi 1–2 phút là chạy lại. Dữ liệu không mất (giữ 90 ngày sau khi pause).

## 4. Những gì KHÔNG đổi trong đợt này (cố ý)

- **Không đổi AI:** Gemini vẫn là AI chính, chain free như kế hoạch free 100%. Xem `ke-hoach-free-100-khong-the.md`.
- **Không đổi thanh toán:** SePay webhook giữ nguyên, chỉ đổi cách ghi `transactions` sang Postgres (xem `FUNCTION_MAP.md`).
- **Không đổi Cloudinary ở Phase 1:** ảnh vẫn qua Cloudinary, code upload đã có sẵn và đã chạy.
- **Không bật Supabase Edge Functions:** AI vẫn chạy ở Netlify Functions. Đừng thêm 1 hệ functions thứ hai.
- **Không đổi tên field ở UI 1 lần:** đổi theo `FIELD_MAP.md`, test từng trang.

## 5. Rủi ro còn lại — nói thẳng

- User email phải reset mật khẩu 1 lần (xem Bước 5). Không có cách nào tránh được khi đổi Auth provider.
- Free Supabase pause sau 7 ngày idle — đã có keep-alive, nhưng nếu GitHub Actions bị tắt thì vẫn pause. Kiểm tra keep-alive chạy thành công mỗi tuần 1 lần.
- Storage Supabase free chỉ 1GB — vì vậy Phase 1 giữ Cloudinary. Đừng chuyển ảnh sang Supabase khi chưa tính lại dung lượng.
- Chưa chạy build / test thật trong gói này. Phải chạy `npm run build` + test checklist trước khi public.
