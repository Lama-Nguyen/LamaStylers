# Lama Stylers — Danh sách lỗi đã soi và fix (bản Supabase)

Ngày: 2026-11-29. Bản này là code đã fix trực tiếp trên dự án gốc v2.2.9,
không phải chỉ báo cáo. Đọc `README-SUPABASE-MIGRATION.md` để làm theo
6 bước tạo project Supabase → chạy SQL → set env → deploy.

## Kết quả kiểm tra sau khi fix (chạy thật trên máy này)

- `npm run build`: PASS (7,7s, 948 module, chunk chính 533KB)
- `npm run test:unit`: **68/68 test pass, 19 file**
- `node --check` toàn bộ 65 file `netlify/functions/**`: PASS
- SQL `01_schema.sql` (82 câu), `02_rls.sql` (68), `03_storage.sql` (10):
  parse được bằng parser Postgres (pglast)
- Grep toàn bộ `src/` + `netlify/`: không còn import `firebase`,
  `firebase-admin`, `admin.firestore()`, `admin.auth()`, `verifyIdToken`
  trong code chạy (chỉ còn vài comment giải thích trong `withAuth.js`).

## Lỗi đã fix — Frontend (đăng nhập / lưu dữ liệu)

1. **User Supabase không có `.uid`** — 56 chỗ trong `src/` dùng `user.uid`
   (Firebase) sẽ trả `undefined` → mọi query tủ đồ/outfit sai user.
   Fix: `useAuth.jsx` chuẩn hóa user thành `{...u, uid: u.id}`.
2. **Profile đổi tên field nhưng UI cũ vẫn đọc tên cũ** — `profile.isPremium`,
   `profile.avatarUrl`, `profile.bodyMeasurements`... Fix: `useAuth.jsx`
   thêm alias camelCase cho mọi field snake_case (`is_premium` ↔ `isPremium`...).
3. **`setRememberMe` không còn tồn tại** — AuthPage gọi hàm này từ `useAuth`
   nhưng bản Supabase mới không export → crash lúc đăng nhập.
   Fix: thêm `setRememberMe` no-op (Supabase tự lưu session).
4. **`getAuthErrorMessage` thiếu tham số fallback** — AuthPage/SettingsPage
   gọi `getAuthErrorMessage(e, '...')` nhưng hàm mới chỉ nhận 1 tham số.
   Fix: nhận `fallback`, thêm map lỗi `auth/google-no-password`,
   `auth/missing-password`, `auth/invalid-credential`.
5. **Đăng nhập Google navigate hủy redirect** — AuthPage `navigate('/home')`
   ngay sau `loginWithGoogle()` sẽ đua với redirect sang Google.
   Fix: bỏ navigate sau Google login; đăng ký email chưa xác minh thì
   hiện hướng dẫn kiểm tra hộp thư thay vì im lặng.
6. **`changePassword` sai chữ ký** — SettingsPage gọi
   `changePassword(mật_khẩu_cũ, mật_khẩu_mới)`, hàm mới chỉ nhận 1 tham số.
   Fix: hàm mới xác minh mật khẩu cũ bằng `signInWithPassword` trước khi đổi;
   tài khoản Google-only báo lỗi rõ thay vì đổi mật khẩu vô ích.
7. **`deleteAccount` không xác minh mật khẩu** — hàm mới bỏ qua mật khẩu
   SettingsPage truyền vào. Fix: xác minh bằng `signInWithPassword`
   (trừ tài khoản Google-only), rồi mới gọi API xóa server.
8. **`isPremiumExpired` không nhận diện ISO string** — Supabase trả
   `premium_expiry` dạng chuỗi, hàm cũ chỉ hiểu Firestore Timestamp
   → Premium không bao giờ hết hạn. Fix: nhận string/Date/Timestamp.
9. **`creditReceipt` / `giftCodeReceipt` dùng `Timestamp.fromMillis`** —
   đã bỏ import Firebase, đổi sang ISO string + cả hai tên field.
   Test `giftCodeReceipt` cập nhật theo hợp đồng mới.
10. **Analytics Firebase còn sót** — `analyticsService.js` import
    `firebase/analytics` → build lỗi sau khi gỡ Firebase. Fix: thành stub
    no-op giữ nguyên API `track*`.
11. **`lastActiveService` ghi Firestore trực tiếp** — đổi sang
    `supabase.from('profiles').update({last_active_at})`.
12. **`mbBankService` ghi Firestore + dùng orderCode làm id** — đổi sang
    bảng `transactions`, tra cứu bằng `order_code`. Lỗi nặng: schema
    `transactions.id` là uuid, insert `id = 'LS-...'` sẽ lỗi ngay.
    Fix: bỏ `id` lúc insert (uuid tự sinh), sửa cả `cancelTransaction`.
13. **MBQRPayment dùng `onSnapshot` Firestore** — Supabase không có.
    Fix: poll trạng thái giao dịch mỗi 2 giây bằng `order_code`.
14. **SettingsPage: `user.getIdToken()` không tồn tại ở Supabase** —
    xuất dữ liệu sẽ crash. Fix: dùng `getAccessToken()` từ `supabase.js`.
15. **SettingsPage: yêu cầu xóa dữ liệu ghi Firestore** — đổi sang
    `supabase.from('deletion_requests').insert(...)`.
16. **StyleAnalysisPage: `styleHistory` ghi Firestore** — đổi sang
    `supabase.from('style_history').upsert(..., {onConflict: 'user_id,month'})`.
17. **`supabaseAdmin.js` throw ngay lúc import** — test chỉ import helper
    CSV cũng chết, cold-start chết theo. Fix: dùng placeholder + warn,
    lỗi chỉ hiện khi gọi Supabase thật.
18. **`firebase.js` đã xóa; `package.json` đã gỡ `firebase`,
    `firebase-admin`, `@firebase/rules-unit-testing`; thêm
    `@supabase/supabase-js`. Thêm `.gitignore` (đã thiếu từ đầu —
    `dist/` và `firestore-debug.log` từng bị commit).**
19. **Test `pendingUploadDocId` import `firebase/app`** — đã viết lại
    không cần Firebase.

## Lỗi đã fix — Backend (36 Netlify Functions)

20. **Toàn bộ 30+ function còn dùng Firebase Admin đã chuyển sang
    Supabase** (`getWardrobe`, `getNotifications`, `generateOutfits`,
    `generateOutfits-background`, `analyzeClothing`, `enhanceClothingAnalysis`,
    `editOutfit`, `havySuggestOutfit`, `generateStyleInsight`, `grantCredits`,
    `grantBonusGeneration`, `missions`, `redeemGiftCode`, `sepayWebhook`,
    `submitOutfitFeedback`, `cleanupTrigger`, `exportUserData`,
    `sendFeedback`, `sendOutfitCreatedEmail`, `notifyDeletionRequest`,
    `getGenerationCreditsStatus`, `getAffiliateSuggestions`, `affiliateClick`,
    `health`, `deleteClothing`, `deleteImage`, `deleteImages`,
    `lib/rateLimits`, `lib/missionsCore`, `lib/sentry`).
    `lib/firebaseAdmin.js` đã xóa.
21. **Xóa `removeBackground.js` (FAL trả phí) và `uploadImage.js`
    (deprecated)** + xóa section timeout của chúng trong `netlify.toml`.
    Frontend: ẩn nút "Tách nền" ở WardrobePage, `backgroundRemovalService`
    thành stub báo rõ "đã tắt vì FAL trả phí", xóa khỏi allowlist `callApi`.
22. **Schema thiếu cột code đã migrate ghi** — bổ sung vào cuối
    `01_schema.sql` (chạy được cả trên DB đã chạy schema cũ):
    `profiles.style_preferences`, `transactions.amount_paid /
    last_webhook_at / completed_at`, `outfits.item_images /
    generation_job_id / version_number / parent_outfit_id`,
    `outfit_generation_jobs.is_premium / quota_used / started_at /
    completed_at / failed_at`, `clothing_items.occasion_tags /
    season_suggestion / cleaned_at`, `feedbacks.type / email / content`,
    `affiliate_clicks.market / category / keyword / source / payload`,
    bảng mới `export_requests`.
23. **`transactions.status` thiếu `'failed'` và `'expired'`** — webhook
    không ghi được giao dịch lỗi, cron không đánh dấu hết hạn.
    Fix: mở rộng CHECK constraint; `sepayWebhook` nhánh thiếu uid giờ
    ghi `failed`; `cleanupTrigger` giờ ghi `expired` thay vì `cancelled`.
24. **CSV export mất cột Type/Email của feedback** — `buildExportCSV`
    đã viết lại cột cho đúng hợp đồng test cũ.
25. **Test `missionsCore` dùng Firestore giả** — viết lại fake theo
    Supabase (`from().select().eq().is().limit()`, `rpc('add_credits')`).
26. **Bug có sẵn được sửa ké:** `generateOutfits-background.js` import
    `getLimit` từ `lib/rateLimits.js` nhưng bản Firestore cũ không export
    hàm này — bản Supabase đã export.

27. **Thumbnail outfit trắng toàn bộ (blocker 2 trong báo cáo đánh giá
    2026-11-29) — ĐÃ FIX:** frontend đọc `outfit.itemImages` nhưng
    `outfitService` trả raw row Supabase (`item_images`), backend tính
    ra `itemImages` rồi bỏ đi bằng `void itemImages`.
    Fix: thêm `mapOutfit` trong `src/services/outfitService.js`
    (`item_images → itemImages`, `title → routeName`, `root_outfit_id →
    rootOutfitId`, `is_favorite → isFavorite`, `worn_count → wornCount`...)
    áp dụng cho `getOutfits`, `getFavoriteOutfits`, `getOutfitVersions`,
    kết quả `generateOutfits` và `editOutfit`; backend
    `generateOutfits-background.js` giờ insert `item_images` +
    `generation_job_id` và backfill thumbnail cho outfit cũ khi job
    chạy lại, `editOutfit.js` giờ insert `item_images` +
    `parent_outfit_id` + `version_number` và trả `itemImages` trong
    response. Outfit cũ tạo trước khi có cột thì `itemImages = []`,
    UI hiện fallback chứ không crash. Đã kiểm chứng bằng test node
    trực tiếp hàm `mapOutfit` (row có `item_images` → `itemImages`
    đúng, row cũ → `[]`, `routeName` fallback "Outfit").
28. **CSP chặn Supabase trên production — ĐÃ FIX trong lúc đánh giá:**
    `netlify.toml` thêm `https://*.supabase.co` và
    `wss://*.supabase.co` vào `connect-src`, bỏ `*.firebaseio.com`.

29. **Resend API đã gỡ (theo yêu cầu 2026-11-29):** xóa
    `netlify/functions/sendOutfitCreatedEmail.js` và
    `netlify/functions/lib/emailHelper.js`; `sepayWebhook.js` không
    còn gọi `sendPremiumConfirmEmail` mà tạo thông báo trong app
    (bảng `notifications`, type `premium`); `notificationService.js`
    bỏ `sendEmailNotification`; `OutfitsPage.jsx` bỏ block gửi email
    1 lần/ngày (thông báo trong app ở `notifyOutfitCreated` vẫn giữ);
    `netlify.toml` bỏ section `[functions.sendOutfitCreatedEmail]`,
    `[functions.bootstrapUserDoc]` (file đã xóa từ trước) và
    `EMAIL_FROM` khỏi `SECRETS_SCAN_OMIT_KEYS`. Không còn chỗ nào
    trong code gọi `api.resend.com` hay đọc `RESEND_API_KEY`.
    Lưu ý: user sẽ không nhận email xác nhận Premium / email outfit
    mới nữa — chỉ nhận thông báo trong app.
30. **Thiết kế lại frontend (Atelier, 2026-11-29):** giữ nền mận tối,
    thêm vàng champagne làm accent phụ — token mới `--gold`,
    `--gold-light`, `--gold-deep` trong `global.css`; aurora đổi
    thành vàng/tím/hồng; `.badge-premium`, `.nav-item.active`
    (kèm chấm vàng), `.eyebrow`, `.gold-rule`, `.serif-accent`,
    `.atelier-hero`, `.atelier-card`, `.chip-gold` mới; HomePage
    viết lại (hero chào mừng + ngày tháng, nút "Hôm nay mặc gì?",
    thẻ điều hướng có vòng tròn icon, banner Premium gradient vàng
    chữ tối, và **thêm error state khi tải lỗi** — trước đây chỉ
    `console.error`); AuthPage đổi accent tím → vàng (tab active
    gradient vàng chữ tối); `index.html` theme-color `#120E20`,
    thêm Playfair italic; PrivacyPolicy sửa Firebase/Firestore
    thành Supabase/Auth + RLS.

## Còn lại — chưa test được trên máy này, cần bạn làm

- Chưa có project Supabase thật → chưa test đăng nhập/lưu dữ liệu
  end-to-end. Làm theo `README-SUPABASE-MIGRATION.md` bước 1–4, rồi
  test theo `CHECKLIST.md` (12 mục).
- User email cũ phải reset mật khẩu 1 lần (không migrate được hash
  Firebase). User Google đăng nhập lại bình thường.
- Race window nhỏ còn lại (đã ghi trong báo cáo migration): cộng
  credit/quota là đọc-rồi-ghi tuần tự, không phải transaction thật.
  `redeemGiftCode` an toàn (unique constraint); `missions` và `sepayWebhook`
  có cửa sổ trùng lặp nhỏ nếu 2 request cùng lúc.
- `exportUserData.js` và `sendFeedback.js` cố tình KHÔNG qua `withAuth`
  (wrapper đó luôn trả JSON, còn 2 endpoint này phải trả file download /
  xử lý token riêng bằng `supabaseAnon.auth.getUser`).
- Giữ Firebase chạy song song 2 tuần sau khi chuyển, rồi mới xóa.
