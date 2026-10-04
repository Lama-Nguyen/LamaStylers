# Fix notes — v2.2.7-patched

## A. generateOutfits.js — refund rate limit (lần 1)

1. Validate wardrobe (≥2 món) **trước** consume.
2. Acquire generation lock **trước** consume.
3. Consume trong `try`; `rateConsumed = true` sau consume thành công.
4. `rateConsumed = false` chỉ sau `batch.commit()` thành công.
5. `finally`: xóa lock + refund nếu `rateConsumed`.

## B. Các fix theo review (lần 2)

### B1. NotificationBell — polling
- **Sai:** `setInterval` mỗi tick `stopPoll()` + `startPoll()` → drift/leak.
- **Fix:** recursive `setTimeout` + cờ `cancelled` khi unmount.

### B2. Gift code premiumExpiry — timezone VN
- **Sai:** `expiry.setDate(+days)` theo clock UTC Netlify.
- **Fix:** hết hạn **23:59:59.999 Asia/Ho_Chi_Minh** sau `config.days` ngày.

### B3. transactions orderCode unique
- **Sai:** `addDoc` + query `orderCode` + `limit(1)` không deterministic nếu trùng.
- **Fix:** `docId = orderCode` (`setDoc`); sepayWebhook / cancel / MBQR onSnapshot đọc theo docId (fallback query cho doc cũ).

### B4. FeedbackButton success UX
- **Sai:** luôn `setSent(true)` dù Telegram fail và anonymous không ghi Firestore.
- **Fix:** success chỉ khi `persisted || notified`.

### B5. OfflineBanner
- Ẩn banner reconnect: 250ms → **1500ms**.

### B6. Onboarding localStorage
- Key theo `uid` (`onboarding_done_v1_${uid}`), vẫn đọc key cũ để không hiện lại.

### B7. ensureUserDoc (authService)
- Helper idempotent: tạo/bổ sung field thiếu (`isPremium`, `credits`, `createdAt`); không ghi đè premium/credits server-owned.
- `register` / `login` / `loginWithGoogle` đều gọi `ensureUserDoc`.

## C. AI Provider Chain — v2.2.8

- `geminiService.js`: model registry mở rộng; config tier = array mạnh→yếu; `callGeminiWithRetry` iterate + early-exit key invalid; thêm `enhance_clothing`.
- `aiProviderChain.js`: FREE/PREMIUM providers reorder; `callGemini25Flash/20Flash/25Pro`; user key thử 2.5-flash trước; Hạ Vy 3 tầng Gemini; `callGeminiRaw` default 2.0-flash.
- `analyzeClothing.js`: đọc `isPremium` từ Firestore; fallback OpenRouter Vision khi Gemini fail.
- `firestore.indexes.json`: thêm `outfits (userId, createdAt DESC)`.
- `package.json`: thêm `recharts`, version 2.2.8.

## D. Production hardening — audit toàn diện (v2.2.9)

Phiên audit riêng, tập trung "build có chạy không" + "luồng cơ bản (login,
features) có thật sự hoạt động không" + "config/rules có khớp code không" —
không chỉ soi JSX mà soi cả runtime behavior và Firestore rules/indexes.

### D1. OutfitsPage.jsx — build-breaking
- **Sai:** `const { user, isPremium, profile } = useAuth()` rồi lại
  `const { ..., isPremium, ... } = useGenerationCredits(...)` — khai báo
  `isPremium` 2 lần cùng scope → `SyntaxError`, Vite/esbuild crash, **không
  build được**.
- **Fix:** bỏ `isPremium` khỏi destructure `useAuth()` (giữ `user`, `profile`
  — vẫn dùng); `useGenerationCredits()` đã trả `isPremium` y hệt giá trị đó.

### D2. firestore.rules — users/{uid} update bị chặn vĩnh viễn (NGHIÊM TRỌNG NHẤT)
- **Sai:** `noWritePremiumFields()`/`noWriteCreditFields()` dùng
  `request.resource.data.keys().hasAny([...])` cho CẢ `create` lẫn `update`.
  Với `update`, field này là document ĐÃ MERGE (cũ + mới), không phải riêng
  phần client gửi — nên hễ user đã có `credits`/`isPremium` (set bởi server
  ngay sau bootstrap, tức ~100% user thật) thì MỌI `update()` sau đó vào
  `users/{uid}` — kể cả không đụng field nhạy cảm — bị `permission-denied`
  vĩnh viễn. Vỡ: `saveBodyMeasurements`, avatar upload, BYOK Gemini key
  (`apiKeyService.js`), `saveFcmToken` (push notif), và `ensureUserDoc` gọi
  mỗi lần **login** (mọi user quay lại) — tức bug này chạm cả luồng login.
- **Fix:** tách `noCreate*Fields()` (giữ nguyên cho create) và
  `noUpdate*Fields()` dùng `diff(resource.data).affectedKeys().hasAny([...])`
  — chỉ chặn field THỰC SỰ thay đổi, đúng pattern Firebase khuyến nghị
  (đã dùng đúng ở `notifications`/`transactions` rules, chỉ riêng 2 hàm này sai).

### D3. firestore.rules — deletion_requests chưa từng có rule
- **Sai:** `SettingsPage.jsx` ("Yêu cầu xoá dữ liệu" — GDPR) ghi thẳng
  `addDoc(collection(db,'deletion_requests'), {...})` nhưng collection này
  **không có match block nào** trong `firestore.rules` → bị CATCH-ALL DENY
  chặn ngay từ đầu. Tính năng chưa từng hoạt động, retry cũng vô ích (deny
  vĩnh viễn, không phải lỗi tạm).
- **Fix:** thêm rule `allow create: if isAuthed() && request.resource.data.uid
  == request.auth.uid` (đúng field `uid` client đang gửi), read/update/delete
  false — theo đúng pattern `feedbacks`.

### D4. firestore.indexes.json — thiếu composite index cho cleanup cron
- **Sai:** `cleanupTrigger.js` → `cleanupStalePendingTransactions()` query
  `.where('status','==','pending').where('createdAt','<',cutoff)` nhưng 2
  index `transactions` hiện có đều KHÔNG có `status` làm field dẫn đầu độc
  lập → `FAILED_PRECONDITION` mỗi đêm. Giao dịch pending bị bỏ quên không
  bao giờ được đánh dấu `expired`.
- **Fix:** thêm index `transactions: status ASC, createdAt ASC`.

### D5. cleanupTrigger.js — orphan Cloudinary cleanup phá "30 ngày khôi phục"
- **Sai:** `cleanupOrphanedCloudinaryImages()` lọc `deletedAt != null` — xoá
  ảnh Cloudinary ngay đêm đầu sau soft-delete, bất kể `expiresAt` (30 ngày,
  set bởi `deleteClothing.js`) đã tới chưa. Đồng thời dùng `!=` trên 2 field
  khác nhau (`deletedAt`, `imagePublicId`) trong cùng query — vi phạm giới
  hạn Firestore, không có composite index tương ứng → nhiều khả năng throw,
  khiến bước `cleanupOrphanedPendingUploads()` chạy sau (cùng 1 try/catch)
  không bao giờ thực thi.
- **Fix:** đổi sang lọc `expiresAt < now` (tôn trọng đúng cửa sổ khôi phục,
  chỉ 1 field nên không cần composite index mới); tách mỗi bước cleanup vào
  try/catch riêng (`for...of` + `errors{}` thay vì 1 try/catch chung).

### D6. AddClothingModal.jsx — "Phân tích Chi tiết" hiển thị sai khi lỗi
- **Sai:** `doEnhance()` tự set đúng `analysisType` ở cả 2 nhánh (thành
  công/thất bại), nhưng `handleDetailedAnalyze` có thêm 1 dòng
  `setAnalysisType('detailed')` vô điều kiện NGAY SAU `await doEnhance(...)`
  — đè mất kết quả `'quick'` mà `doEnhance` vừa set khi enhance lỗi. User mất
  đúng credit nhưng UI báo nhầm "Phân tích Chi tiết ✓" dù đã fallback.
- **Fix:** xoá dòng `setAnalysisType('detailed')` dư ở `handleDetailedAnalyze`.

### D7. havySuggestOutfit.js — trừ quota oan khi AI lỗi kỹ thuật
- **Sai:** khi toàn bộ AI provider chết (không phải quota/content_unsafe —
  2 case đó đã throw sớm), code vẫn rơi xuống `consumeHavyQuota()` — trừ 1
  lượt chat/ngày cho câu trả lời lỗi không phải do user.
- **Fix:** thêm cờ `chainSucceeded`; chỉ gọi `consumeHavyQuota()` khi AI trả
  lời thành công thật; nhánh lỗi trả `quota_used`/`quota_limit` giữ nguyên
  (không tăng) + `charge_credit: false`.

### D8. havySuggestOutfit.js + HaVyCompanion.jsx — double-charge credit mốc 10
- **Sai:** client tự suy `willDeduct = quota_used % 10 === 0` từ số quota
  server trả — nếu tin nhắn NGAY SAU mốc 10 bị lỗi kỹ thuật (D7), quota đứng
  yên đúng ở mốc chia hết cho 10, client tính lại vẫn `true` → gọi
  `deductCredits` **trùng lần 2** cho cùng 1 mốc (`deductCredits.js` không có
  cơ chế chống trùng).
- **Fix:** server tự tính `charge_credit` (true CHỈ đúng lúc vừa thật sự tăng
  qua mốc 10, trong nhánh thành công); client dùng thẳng `result.charge_credit`
  thay vì tự suy `% 10 === 0`.

### D9. JobStatusPanel.jsx — nút "Huỷ" không ai bấm kịp
- **Sai:** `OutfitsPage.jsx` bắn `onProgress('validating')` rồi
  `onProgress('processing')` liên tiếp CÙNG 1 TICK (trước khi request mạng
  9s bắt đầu) → trạng thái `'validating'` gần như không kịp render. Nút Huỷ
  (`canCancel = status==='validating'`) tồn tại &lt;1 frame, không ai bấm kịp
  trong thực tế suốt vòng đời request.
- **Fix:** `canCancel = status === 'validating' || status === 'processing'`
  — cho phép huỷ trong lúc chờ 9s (lúc user thực sự cần huỷ).

### D10. FeedbackButton.jsx — báo "đã gửi" dù feedback ẩn danh bị mất
- **Sai:** `notified = true` được set chỉ vì `callApi('sendFeedback',...)`
  không throw — không đọc field `telegram` thật trong response.
  `sendFeedback.js` CHỦ Ý luôn trả HTTP 200 dù Telegram thất bại/chưa cấu
  hình (để không vỡ UI). User CHƯA đăng nhập (Firestore backup chỉ chạy khi
  có `user.uid`, xem B4) bị mất feedback trong im lặng mỗi khi
  `TELEGRAM_BOT_TOKEN` chưa set (production hiện chưa set) — UI vẫn báo
  "Đã gửi thành công 💜".
- **Fix:** đọc `tgResult?.telegram === true` thay vì suy từ "không throw".

### D11. Dọn dẹp docs/config (không phải bug runtime, nhưng ảnh hưởng deploy)
- `DEPLOY.md`: bổ sung `GEMINI_PRO_API_KEY` (dùng thật trong
  `aiProviderChain.js` cho Premium, có fallback graceful nếu thiếu nên
  không lỗi, nhưng thiếu tài liệu — Premium có thể đang âm thầm dùng chung
  model với Free nếu key này chưa từng được set).
- `.env.local.example`: xoá `REPLICATE_API_KEY` (0 chỗ nào trong code còn
  dùng — tính năng xoá nền hiện chạy qua `FAL_API_KEY`/fal.ai, đã thêm dòng
  đúng thay thế).
- `firestore.rules`: chú thích rõ `outfit_generation_jobs` là di sản
  Background Functions cũ (0 chỗ nào trong code còn tạo/đọc collection này)
  — giữ rule (an toàn, không hại), quyết định xoá hẳn để sau.

### Đã verify kỹ, xác nhận KHÔNG có bug (để khỏi phải soi lại)
- ~~`sepayWebhook.js`: giá xác thực qua `PACKAGES` map server-side, không tin
  field `amount` client gửi; idempotency + batch atomic đúng.~~ **Đính chính
  (xem mục E1):** phần giá qua `PACKAGES` map đúng như ghi, nhưng
  "idempotency + batch atomic đúng" SAI — không có `runTransaction` nào bọc
  toàn bộ luồng check-idempotency → đọc txn → ghi kết quả, chỉ `batch` rời
  rạc ở bước cuối. Đã fix trong đợt E — xem chi tiết bên dưới.
- `generateOutfits.js`, `editOutfit.js`: lock + refund rate-limit + versioning
  đúng pattern.
- `withAuth.js`/`netlifyAdapter.js`: CORS/sanitizeObject/logAPIError wiring
  đúng như HOANTHIEN_CHANGELOG mô tả.
- `redeemGiftCode.js`/`dateUtils.js`: fix timezone VN 23:59:59 đúng.
- Body measurements: xác nhận CHỈ là prompt instruction ("PHẢI thêm gợi ý
  theo cm"), không có code nào validate AI có tuân thủ — giới hạn cố hữu của
  prompt-based feature, không phải bug sửa được bằng code.
- `preferenceSummary.js`: ngưỡng `MIN_TOTAL_FOR_SUMMARY = 5` là chủ ý
  (comment giải thích rõ), user mới "mù preference" là by design.
- remoteConfig (client + server): xác nhận chết CẢ 2 ĐẦU —
  `fetchAndActivate()` không bao giờ được gọi phía client, server không ai
  `require()`. Match % hiện tại = trung bình cộng đơn giản 4 điểm AI tự
  chấm, không dùng trọng số remoteConfig định điều khiển. Đây là quyết định
  sản phẩm (nối lại thật hay xoá scaffolding), chưa tự ý xử lý.

## E. Audit toàn diện (Auth/rules/locks, AI chain, payment, cleanup, frontend) — v2.2.9

Fix theo đúng thứ tự đã audit. Mỗi mục ghi Sai/Fix ngắn gọn — chi tiết đầy
đủ (lý do, cách tái hiện) nằm trong code comment tại đúng vị trí sửa.

### E1. sepayWebhook.js — thiếu transaction cho toàn luồng idempotency
- **Sai:** idempotency-check, đọc `transactions`, đọc `users` (tính
  `premiumExpiry` cộng dồn), và ghi kết quả là các bước `.get()`/`.update()`
  rời rạc — không có gì khoá lại nếu 2 webhook trùng `txnCode` tới gần đồng
  thời (SePay tự retry, hoặc mạng làm webhook tới trễ). Biểu hiện cụ thể: (a)
  Premium có thể kích hoạt/ghi nhận sai khi duplicate; (b) 2 lần chuyển thiếu
  liên tiếp (`underpaid`) có thể làm mất 1 khoản do đọc `amountPaid` cũ.
- **Fix:** gộp toàn bộ vào 1 `db.runTransaction()`. Xoá `checkAlreadyProcessed`
  (dead code sau khi gộp).

### E2. sepayWebhook.js — status `expired` bị webhook bỏ qua
- **Sai:** `cleanupTrigger.js` đánh dấu giao dịch pending quá 20 phút thành
  `expired`, nhưng webhook chỉ nhận `pending`/`underpaid` — nếu ngân hàng xử
  lý chậm hơn 20 phút (thực tế với chuyển khoản liên ngân hàng VN giờ cao
  điểm), tiền đã chuyển nhưng Premium không bao giờ được kích hoạt.
- **Fix:** nhận thêm `expired` vào danh sách status webhook xử lý được
  (trong cùng transaction E1), coi như `underpaid` (chuyển tiếp về
  `underpaid` nếu chưa đủ tiền).

### E3. sepayWebhook.js — thiếu validate `accountNumber`
- **Sai:** payload có field `accountNumber` nhưng không được dùng ở đâu —
  defense-in-depth thiếu nếu SePay dùng chung 1 webhook cho nhiều tài khoản.
- **Fix:** thêm check optional qua env `SEPAY_EXPECTED_ACCOUNT` (không set
  = không enforce, không phá webhook hiện tại nếu chưa kịp cấu hình).

### E4. sepayWebhook.js — dead import `getRawBody`
- **Sai:** import nhưng không dùng (raw body tự xử lý riêng qua
  `event.isBase64Encoded`, đúng cho Netlify Lambda). `getRawBody.js` viết
  theo model Node stream (Express-style) — footgun nếu ai đó nhầm gọi nó
  với Lambda `event`.
- **Fix:** xoá import không dùng.

### E5. redeemGiftCode.js — double-redeem race condition
- **Sai:** đọc `userSnap` → check `usedGiftCodes` → ghi update là các bước
  rời rạc. 2 request cùng `code` gần như đồng thời (double-click, hoặc script
  gửi song song — không cần hiểu HMAC/webhook gì cả) đều pass check, credits
  cộng 2 lần dù `usedGiftCodes` (arrayUnion) chỉ chứa code 1 lần.
- **Fix:** bọc toàn bộ trong `db.runTransaction()`.

### E6. analyzeClothing.js — consume rate limit trước validate, thiếu refund
- **Sai:** `checkAndConsumeRateLimit` chạy TRƯỚC khi validate `imageBase64` —
  input thiếu/sai vẫn trừ 1 lượt trước khi throw `invalid-argument`. Đồng
  thời không có refund nếu Gemini+OpenRouter đều fail hoặc JSON parse thất
  bại hoàn toàn (khác `generateOutfits.js`/`editOutfit.js` cùng pattern).
- **Fix:** đảo thứ tự validate-trước-consume; thêm `rateConsumed` flag +
  `refundRateLimit` trong `catch`, đúng pattern 2 file kia.

### E7. havySuggestOutfit.js + HaVyCompanion.jsx — credit fire-and-forget
- **Sai:** trừ credit mốc 10 tin hoàn toàn phụ thuộc 1 network call riêng
  từ client, không await, chỉ `.catch()` để log. Đóng tab/mất mạng đúng lúc
  là né được charge — quota đã tăng ở server nhưng credit không hề bị trừ.
- **Fix:** gộp trừ credit NGAY TRONG transaction `consumeHavyQuota` (đọc cả
  `users/{uid}` doc, trừ atomic đúng lúc vừa chạm mốc 10). Xoá hẳn cơ chế
  cũ + biến/import không còn dùng ở client (`willDeduct`, `deductCredits`
  import). Response đổi `charge_credit` → `credit_charged`/`credits_remaining`
  (chỉ để hiển thị UI, không còn ý nghĩa "client cần tự trừ").

### E8. deleteAccountData.js + authService.js — timeout + thứ tự xoá
- **Sai (a):** không có `withTimeoutGuard`, xoá 11 collection TUẦN TỰ — dễ
  vượt 10s hard-kill với user nhiều item, để lại tài khoản xoá dở dang.
- **Sai (b):** `authService.js` xoá Firebase Auth account TRƯỚC khi gọi
  cascade Firestore/Cloudinary — nếu cascade fail giữa chừng (network,
  lỗi server tạm thời — không chỉ timeout), Auth mất vĩnh viễn nhưng
  Firestore/Cloudinary data orphan KHÔNG CÁCH NÀO tự dọn vì user không đăng
  nhập lại được để retry. Đối lập ngược với chính lý do comment cũ đưa ra.
- **Fix (a):** song song hoá toàn bộ bước xoá bằng `Promise.all` (độc lập,
  không ràng buộc thứ tự nghiệp vụ giữa các collection), bọc
  `withTimeoutGuard(9_000)` + convert `TimeoutError` → `HttpsError` đúng
  cách. **Fix (b):** đảo thứ tự — cascade trước (idempotent, retry an toàn),
  `deleteUser()` sau cùng.

### E9. useOnlineStatus.jsx — `debounceRef` không khai báo
- **Sai:** dùng `debounceRef.current` nhưng `useRef` không import, biến
  không tồn tại ở đâu trong scope — `ReferenceError` ngay khi sự kiện
  `online`/`offline` fire lần đầu. `setIsOnline(true)` không bao giờ chạy
  được → `isOnline` kẹt ở giá trị lúc mount, PWA báo offline sai vĩnh viễn
  sau lần mất mạng đầu tiên (ảnh hưởng `OfflineBanner`, `WardrobePage`,
  `OutfitsPage`, `AddClothingModal`, `HaVyCompanion`, `App.jsx`).
- **Fix:** thêm `useRef` vào import + khai báo `const debounceRef =
  useRef(null)`. Thêm luôn `clearTimeout` trong cleanup function (phòng
  memory leak nhỏ khi unmount đúng lúc debounce timer đang chờ).

### E10. aiProviderChain.js — content-safety fail-open không báo Sentry
- **Sai:** nhánh catch khi content-safety API lỗi mạng/exception (không
  phải thiếu key) chỉ `console.warn`, không `captureException` — khác hẳn
  nhánh thiếu key (đã có Sentry). Mọi lỗi mạng tạm thời của OpenRouter
  (khá thường xuyên trên free-tier) khiến kiểm duyệt tự tắt âm thầm mà
  team không biết.
- **Fix:** thêm `getSentry().captureException(...)` vào nhánh catch.

### E11. removeBackground.js — orphan ảnh khi tách nền lần 2+
- **Sai:** tách nền lần 2 trở lên, ảnh kết quả lần 1 (`previousPublicId`)
  bị ghi đè trong Firestore mà không xoá khỏi Cloudinary — không document
  nào còn tham chiếu, orphan vĩnh viễn mà `cleanupTrigger.js` không biết
  tới (chỉ query theo `clothing_items.expiresAt`).
- **Fix:** xoá `previousPublicId` khỏi Cloudinary SAU KHI `itemRef.update()`
  Firestore thành công (không phải trước — tránh broken image nếu update
  fail giữa chừng). Lỗi xoá chỉ log warn, không chặn response.

### E12. cleanupTrigger.js — `destroy` từng cái thay vì bulk
- **Sai:** gọi Cloudinary REST `image/destroy` + tự ký HMAC tuần tự từng
  ID trong loop (tối đa 20 round-trip mạng nối tiếp/hàm) — dễ vượt 10s khi
  `ORPHAN_LIMIT` đầy, dù đã có sẵn `deleteImages()` bulk trong
  `lib/cloudinary.js`.
- **Fix:** đổi sang `deleteImages()` bulk (`cloudinary.api.delete_resources`,
  1 call/100 ID) cho cả `cleanupOrphanedCloudinaryImages` và
  `cleanupOrphanedPendingUploads`. Check kết quả bằng "key có mặt trong
  `deleted` object" (không cắm chắc 1 chuỗi status cụ thể — không có
  `node_modules` trong môi trường audit để xác nhận 100% format response,
  cách check này bền vững hơn dù format thực tế là gì).

### E13. generateOutfits.js / editOutfit.js — lock TTL quá dài
- **Sai:** `generation_locks` TTL 60s trong khi AI budget (`withTimeoutGuard`)
  chỉ 8.5s và Netlify hard-kill 10s cứng — nếu hard-kill xảy ra ở bước sau
  AI call (không có timeout guard riêng), lock không được xoá (Lambda bị
  freeze, `finally` không chạy), user bị khoá tính năng oan ~50s dù request
  trước đã chết hẳn.
- **Fix:** giảm TTL xuống 15s — đủ margin cho worst-case thực tế (~10.5s)
  mà không khoá oan quá lâu nếu hard-kill xảy ra. (Không đổi
  `analyzeClothing.js`'s lock 30s — nằm ngoài phạm vi đã audit, chưa nghiêm
  trọng tới mức tương đương.)

### E14. getWardrobe.js — `.offset()` tốn read quota
- **Sai:** `.offset()` vẫn tính phí đọc toàn bộ N document bị skip trước khi
  trả kết quả (không giống SQL OFFSET) — tốn read quota tỷ lệ `page*limit`
  thay vì `limit` trên Firebase Spark (50K reads/ngày). *Lưu ý: function
  này hiện không được gọi từ đâu trong `src/` (dead endpoint) — sửa theo
  đúng thứ tự đã audit, không phá vỡ luồng nào vì chưa client nào dùng.*
- **Fix:** đổi sang cursor-based pagination (`startAfter`). Đổi contract:
  client gửi `lastCreatedAt` thay vì `page` number — không hỗ trợ nhảy
  thẳng trang N, chỉ next tuần tự (hạn chế cố hữu của cursor pagination).

### E15. firebaseAdmin.js — message lỗi trỏ sai file
- **Sai:** error message trỏ "Vercel"/"DEPLOY_VERCEL.md" — file không còn
  tồn tại, project đã migrate hẳn sang Netlify.
- **Fix:** trỏ đúng `DEPLOY.md` (có bảng hướng dẫn lấy Service Account
  JSON cụ thể).

### E16. offlineCache.js — Timestamp mất `.toMillis()` qua Dexie
- **Sai:** `createdAt` (Firestore `Timestamp` instance) bị `bulkPut()` vào
  IndexedDB — structured clone chỉ giữ own properties, mất hết prototype
  (bao gồm `.toMillis()`). Fallback `a.createdAt?.toMillis?.() ?? a.createdAt
  ?? 0` trả về chính object mất method đó (không phải `0`, vì truthy) →
  `tb - ta` = `NaN` → sort không xác định khi offline.
- **Fix:** convert `createdAt` sang `.toMillis()` (number) NGAY TRƯỚC KHI
  lưu vào Dexie (`wardrobeCache.save`/`outfitsCache.save`), thay vì cố phục
  hồi sau khi đọc ra (không thể — dữ liệu gốc đã mất qua clone). `load()`
  vẫn giữ optional-chaining fallback cho dữ liệu cũ đã lưu trước fix này.

### E17. netlify.toml — CSP chặn `gstatic.com` cho service worker
- **Sai:** `firebase-messaging-sw.js` dùng `importScripts()` tới
  `www.gstatic.com` để load Firebase SDK cho push notification, nhưng
  domain này chưa từng có trong `script-src` whitelist. CSP trên response
  của chính file SW áp dụng cho execution scope của nó (kể cả
  `importScripts`) — toàn bộ push notification chết âm thầm, không phải
  do thiếu config Firebase như comment cũ trong file SW từng ghi.
- **Fix:** thêm `https://www.gstatic.com` vào `script-src`.

### E18. aiProviderChain.js / geminiService.js — chuỗi provider không per-call timeout
- **Sai:** chuỗi fallback 6-10 provider (outfit) hoặc 4-8 model (analyze,
  gồm cả retry JSON lần 2) chạy tuần tự, không timeout riêng từng lệnh gọi
  — tất cả bọc chung 1 `withTimeoutGuard(8_500)`. 1 provider "treo" (network
  chậm, không lỗi ngay) đủ để nuốt hết budget của cả chuỗi trước khi kịp
  thử hết; vì `Promise.race` không huỷ được `fn()` đang chạy, provider call
  còn lại tiếp tục chạy ngầm sau khi client đã nhận lỗi timeout.
- **Fix:** thêm `fetchWithTimeout()` (helper dùng chung, `AbortController`
  4s) cho cả 3 điểm `fetch()` trực tiếp trong `aiProviderChain.js`
  (`fetchOpenRouter`, `callXtRouter`, `callGeminiHavyModel`). SDK
  `@google/generative-ai` (dùng trong `callGeminiWithRetry` cho
  `analyzeClothing`/`enhanceClothingAnalysis`) không gọi qua `fetch()` trực
  tiếp nên không áp dụng được `AbortController` theo cùng cách — dùng
  `Promise.race()` per-model thay thế (không huỷ được lời gọi SDK đang chạy
  ngầm nếu thua race, nhưng vẫn ngăn đúng vấn đề cốt lõi: model treo không
  còn chặn toàn bộ vòng lặp thử nhiều model).

### Ghi chú cho lần audit sau
- Dòng "sepayWebhook.js ... idempotency + batch atomic đúng" ở mục cuối
  phần B/D (phía trên) đã sai — xem đính chính ngay tại đó + E1. Bài học:
  khẳng định "đã verify, không có bug" cần kèm bằng chứng cụ thể (dòng nào,
  cơ chế gì) để lần sau đối chiếu được, không chỉ kết luận chung chung.

## Test infrastructure (mới thêm)

`tests/unit/` — chạy `npm run test:unit`, không cần gì thêm ngoài
`npm install`. `tests/integration/` — chạy `npm run test:integration`
(tự động dựng Firebase Emulator qua `firebase emulators:exec`, cần
`firebase.json` đã có sẵn ở root). Chi tiết từng file xem comment đầu file.

**Giới hạn cần biết**: các test integration được viết trong môi trường
không có network/`node_modules` để tự chạy `vitest`/emulator thật — đã tự
verify logic độc lập qua Node `assert` built-in (copy nguyên hàm thật ra
test riêng) nơi làm được, nhưng **chưa từng chạy `npm run test:integration`
thật sự thành công**. Việc đầu tiên nên làm ở máy có đủ điều kiện: chạy thử
bộ test này, sửa các lỗi cấu hình/cú pháp nhỏ nếu emulator phát hiện ra gì
đó môi trường viết code không thể tự kiểm chứng (ví dụ format chính xác
response của 1 số API bên thứ 3, chi tiết Auth Emulator REST endpoint).

## G. Quét sâu `lib/` + toàn bộ Netlify Functions chưa từng đọc

Lần audit E chỉ đọc `netlify/functions/*.js` cấp cao, bỏ sót phần lớn
`netlify/functions/lib/` (bao gồm cả `lib/outfit/` — 6 file) và ~11 function
chưa từng đọc. Quét lại đầy đủ, tìm thêm 13 bug (#20-33), fix theo đúng thứ
tự ưu tiên. Đã viết kèm bộ test (`tests/`) nhắm đúng các bug quan trọng
nhất — xem "Test infrastructure" ở trên.

### G1 (#21-25). exportUserData.js — viết lại toàn bộ
- **Sai:** `userDoc.exists()` gọi như method nhưng là property — **crash
  100% mọi lần gọi**, function này không hoạt động được ở trạng thái cũ.
  Kèm theo: thiếu import `logError` (ReferenceError bên trong chính khối
  catch, che mất lỗi thật), không dùng `withAuth`/`withTimeoutGuard` (tự
  viết auth/CORS thủ công, 5 query tuần tự không timeout), filename từ
  email chưa sanitize, dead import `AdmZip` + dead computation `base64`/`size`.
- **Fix:** viết lại toàn bộ theo đúng convention hệ thống nhưng KHÔNG dùng
  `withAuth`/`toNetlifyHandler` (thiết kế cho JSON response, gò ép file
  download vào đó phải double-encode không cần thiết) — copy đúng phần
  verify token + CORS quan trọng, dùng riêng cho đúng nhu cầu trả file.

### G2 (#20). getCloudinarySignature.js — thiếu giới hạn upload
- **Sai:** chữ ký chỉ ràng buộc `folder`/`public_id`/`overwrite` — không
  giới hạn kích thước hay loại file. Client có thể tự thêm `resource_type:
  'video'`/`'raw'` hoặc file dung lượng bất kỳ khi upload thật, ăn hết
  quota storage/bandwidth Cloudinary free-tier.
- **Fix:** thêm `max_bytes` (10MB) vào chữ ký — **bắt buộc sửa đồng thời cả
  2 file client** (`wardrobeService.js`, `userService.js`) để gửi đúng
  `max_bytes` khi upload thật, nếu không chữ ký mismatch và MỌI upload sẽ
  fail. Thêm client-side size check trước khi upload (UX, tránh chờ network
  vô ích).

### G3 (#26). generateStyleInsight.js — race condition lãng phí Gemini quota
- **Sai:** check-only rồi consume SAU cả 1 lệnh AI (tối đa 8.5s ở giữa) — 2
  request đua nhau đều pass check, đều tốn 1 lần gọi Gemini free-tier, dù
  `consumeRateLimit`'s transaction vẫn tự bảo vệ đúng con số cuối (không
  sai lệch dữ liệu, chỉ lãng phí AI call cho request chắc chắn bị từ chối).
- **Fix:** đảo thứ tự — consume TRƯỚC (transaction), refund nếu AI thất
  bại, đúng pattern `rateConsumed` đã dùng ở `analyzeClothing.js`.

### G4 (#29, #30). aiProviderChain.js / aiOrchestrator.js — validate outfit AI trả về
- **Sai (điều chỉnh so với nhận định ban đầu):** nghi ngờ đầu tiên là
  `lib/outfit/resultParser.js` + `lib/schemas.js` (`stub = {parse: v=>v}`
  không validate gì) — khi viết test mới phát hiện `parseOutfitResponse()`
  **không được gọi ở bất kỳ đâu, dead code**. Luồng thật đi qua
  `parseOutfitJson()` trong chính `aiProviderChain.js` (dùng chung bởi cả 8
  hàm provider), chỉ check `Array.isArray && length > 0` — không check
  shape bên trong mỗi outfit. Thiếu `items` hoặc `items` sai kiểu (string)
  lọt qua nguyên xi, gây `TypeError` xa nguồn gốc ở `aiOrchestrator.js`.
- **Fix:** thêm validate mỗi outfit phải có `items` là mảng non-empty ngay
  tại `parseOutfitJson` — throw sớm kích hoạt đúng cơ chế fallback sang
  provider tiếp theo đã có sẵn. Thêm log warning ở `aiOrchestrator.js` khi
  outfit rỗng sau khi map ID (case AI hallucinate ID không tồn tại —
  `parseOutfitJson` không có ngữ cảnh tủ đồ thật nên không tự bắt được,
  chỉ có thể giám sát tần suất qua log).

### G5 (#28). sendFeedback.js — Telegram HTML injection
- **Sai:** `content`/`type`/`email`/`url` (input user) chèn thẳng vào
  message `parse_mode: 'HTML'` không escape. `sanitizeText()` có sẵn trong
  `inputSanitizer.js` KHÔNG đủ — regex `<[^>]*>/g` chỉ xóa cặp ngoặc nhọn
  hoàn chỉnh, bỏ sót dấu `<` đơn lẻ (ví dụ user gõ "nút này < nút kia") vẫn
  có thể khiến Telegram reject toàn bộ message, mất feedback thật oan.
- **Fix:** viết `escapeTelegramHtml()` riêng (escape `&`/`<`/`>` thành
  entity), áp dụng cho MỌI field user-controlled, không chỉ `content`.

### G6 (#31). inputSanitizer.js — sanitizeObject không đệ quy
- **Sai:** chỉ xóa `__proto__`/`constructor`/`prototype` ở cấp độ top-level
  — payload lồng nhau (`{data:{items:[{"__proto__":...}]}}`) lọt qua
  nguyên vẹn, sai lệch với comment ở `withAuth.js` khẳng định bảo vệ "MỌI
  handler".
- **Fix:** đệ quy vào cả nested object lẫn array, giới hạn độ sâu (20) để
  tránh payload cố tình lồng cực sâu gây stack overflow.

### G7 (#32). sentry.js — counter in-memory không hoạt động đúng trên serverless
- **Sai:** `_errorCounters` là biến module-level trong bộ nhớ — trên
  Netlify Functions/Lambda, mỗi cold start là 1 process mới, nhiều instance
  chạy song song có bộ nhớ riêng, nên count gần như không bao giờ đếm đúng
  tổng lỗi thật, khiến `_alertOnHighErrorRate` gần như không bao giờ
  trigger dù tổng lỗi thực tế đã cao.
- **Fix:** chuyển sang Firestore transaction, cùng pattern
  `rate_limits`/`generation_locks` đã có sẵn — counter chia sẻ đúng giữa
  mọi instance. `captureAPIError` giờ `async`, tự bọc try/catch nội bộ đầy
  đủ (không để lỗi Firestore làm hỏng luồng report lỗi chính).

### G8 (#33). logger.js — mọi logWarn tự động tốn Sentry quota
- **Sai:** MỌI `logWarn` (kể cả warning informational vô hại) đều tự động
  gửi Sentry — dễ cạn quota Sentry free-tier, khiến khi thực sự có lỗi
  nghiêm trọng cần biết, quota đã hết.
- **Fix:** thêm cờ tùy chọn `extra._skipSentry: true` cho từng lời gọi cụ
  thể, mặc định giữ nguyên hành vi cũ (luôn gửi) để tương thích ngược 100%.
  Áp dụng 1 ví dụ (`analyzeClothing.js`'s "MIME type không detect được" —
  phụ thuộc dữ liệu user, không liên quan sức khỏe hệ thống). Việc rà soát
  toàn bộ 28 file để quyết định `logWarn` nào nên tắt Sentry là công việc
  tinh chỉnh liên tục dựa trên dữ liệu tần suất Sentry thật, không phải sửa
  1 lần dứt điểm — cần Liam tự quyết theo mức độ ồn ào thực tế đang gặp.

### G9 (#27). getNotifications.js — cùng bug `.offset()` như E14
- **Sai/Fix:** giống hệt `getWardrobe.js`/E14 — đổi sang cursor-based
  pagination. Cũng là dead endpoint (không client nào gọi), sửa theo đúng
  thứ tự đã audit, không phá vỡ luồng nào.

### Chưa xử lý / để Liam tự quyết
- **#22, #25** (dead computation, filename sanitize) — đã tự fix trong lúc
  viết lại `exportUserData.js` (G1), không tách riêng vì cùng 1 file.
- Việc rà soát toàn bộ 28 function để áp `_skipSentry` (G8) đúng chỗ, và
  việc chạy thử `npm run test:integration` lần đầu ở môi trường có đủ điều
  kiện (xem "Test infrastructure" ở trên) — 2 việc nên làm sớm nhất tiếp
  theo, ngoài phạm vi 1 lần audit-fix có thể tự hoàn tất.

## H. Deploy/workflow — verify claim bên ngoài + quét tài liệu chưa từng đọc

Nhận 1 danh sách 12 claim (A1-A4, B1-B8) về vì sao deploy/production hay
lỗi dù code/dev êm. **Không tin thẳng — verify từng claim qua code/tài liệu
thật trước khi sửa gì.** Song song, đọc nốt 7 file tài liệu ở root chưa
từng quét qua 3 lần audit trước (`DEPLOY_BEGINNER.md`, `NETLIFY_SETUP.md`,
`MIGRATION_CHECKLIST.md`, `PROGRESS.md`, `README.md`,
`CHANGELOG_UPLOAD_REFACTOR.md`, `HOANTHIEN_CHANGELOG.md`) — phát hiện thêm
2 vấn đề tài liệu, 1 trong đó nghiêm trọng hơn cả 12 claim ban đầu.

### H1. DEPLOY_BEGINNER.md — toàn bộ tài liệu mô tả sai kiến trúc (phát hiện mới, không nằm trong 12 claim ban đầu)
- **Sai:** Tài liệu 386 dòng "dành cho người mới bắt đầu" mô tả kiến trúc
  Firebase Cloud Functions trực tiếp — thư mục `functions/` riêng với
  `package.json` riêng, lệnh `firebase deploy`, kết quả cuối
  `https://lama-stylers.web.app` (Firebase Hosting). Đây là kiến trúc từ
  GIAI ĐOẠN ĐẦU TIÊN (trước cả Vercel, theo `PROGRESS.md` dòng 1: "Tiến độ
  chuyển đổi Firebase Functions -> Vercel"), hoàn toàn không khớp source
  code hiện tại (Netlify Functions). Khác 3 file changelog cùng lứa
  (`CHANGELOG_NETLIFY_MIGRATION.md`, `MIGRATION_CHECKLIST.md`,
  `CHANGELOG_UPLOAD_REFACTOR.md`) đều có banner "Deprecated" ngay đầu,
  `DEPLOY_BEGINNER.md` **không có cảnh báo nào** — và tên file "dành cho
  người mới" khiến nó dễ bị đọc nhầm nhất trong toàn bộ tài liệu, đúng đối
  tượng ít khả năng tự nhận ra sự khác biệt kiến trúc nhất.
- **Fix:** thêm banner Deprecated đúng convention 3 file kia, đặt ngay đầu
  file (trước cả mục lục) vì đây là tài liệu dạng đọc tuần tự từ trên
  xuống. Không xóa nội dung — giữ giá trị lịch sử theo đúng cách dự án đã
  chọn cho 3 file changelog kia.

### H2. HOANTHIEN_CHANGELOG.md — 1 dòng sai fact về resultParser.js
- **Sai:** dòng cũ khẳng định `schemas.js`'s `validateAndParse` "vẫn dùng
  thật qua `resultParser.js`" — verify lại qua `grep` cho thấy
  `parseOutfitResponse()` (hàm duy nhất gọi `validateAndParse`) không được
  gọi ở bất kỳ đâu khác, là dead code (đã xác nhận kỹ ở mục G4/bug #29).
  Không xác định được đây là sai từ đầu hay đúng tại thời điểm viết rồi
  code sau đó bị refactor mà quên cập nhật changelog.
- **Fix:** đính chính ngay dưới dòng gốc, giữ nguyên dòng gốc (lịch sử),
  trỏ sang FIX_NOTES.md mục G4 để đối chiếu đầy đủ.

### Verify 12 claim (A1-A4, B1-B8) — kết quả

**Đúng, đã sửa:**
- **A1** (thiếu `package-lock.json`) — đúng, không có lockfile nào trong
  repo. **Không tự sửa được** — cần chạy `npm install` thật ở máy có
  network để tạo lockfile phản ánh đúng dependency tree, không thể tự bịa
  nội dung có ý nghĩa trong môi trường không cài được package.
- **B1** (CSP thiếu domain reCAPTCHA + `dev` script không áp CSP) — đúng cả
  2 phần, đúng dòng số. Về mức độ nghiêm trọng: App Check
  (`ReCaptchaV3Provider`) chỉ khởi tạo NẾU `VITE_RECAPTCHA_SITE_KEY` được
  set (`firebase.js` dòng 50), và có comment chính chủ xác nhận "App Check
  không còn được server-side verify trên Netlify Functions" — nên tác động
  thực tế hẹp hơn nhiều so với trình bày ban đầu (không ảnh hưởng bảo mật
  backend, chỉ ảnh hưởng App Check phía client nếu key có được set). Đã
  thêm `https://www.google.com` vào `script-src` + `frame-src`
  (`netlify.toml`). Đã thêm script `dev:full` = `netlify dev` (không đổi
  default `dev` = `vite`, tránh phá thói quen dùng cho việc chỉ sửa UI),
  cập nhật `README.md` dùng script mới + giải thích rõ 2 chế độ khác nhau.
- **B3** (thiếu try/catch cho `admin.credential.cert`) — đúng, JSON.parse
  chỉ bắt lỗi cú pháp, không bắt lỗi credential sai format (private_key mất
  `\n`) ở bước sau. Đã bọc try/catch với message gợi ý đúng nguyên nhân.
- **B6** (Firestore Rules/Indexes cần deploy riêng) — đúng bản chất (Netlify
  deploy không đụng Firestore), nhưng trích dẫn "đúng như DEPLOY.md §1" chỉ
  đúng 1 phần — §1 có thật nhưng chỉ có lệnh `firestore:rules`, hoàn toàn
  không có bước `indexes`. Đối chiếu `NETLIFY_SETUP.md`/`README.md` thì cả
  2 đều dùng `firebase deploy --only firestore` (đầy đủ cả rules+indexes)
  — 3 tài liệu không đồng bộ, chỉ `DEPLOY.md` thiếu. Đã đồng bộ `DEPLOY.md`
  theo 2 nguồn kia.
- **B7** (SePay IP allowlist reject cứng dù HMAC hợp lệ) — đúng chính xác
  tuyệt đối, kể cả số dòng. Không sửa code (đây là bảo vệ đúng đắn, đánh
  đổi hợp lý), chỉ note rủi ro vận hành nếu SePay đổi hạ tầng IP.
- **B8** (`SEPAY_EXPECTED_ACCOUNT` thiếu trong `DEPLOY.md`) — đúng, và đây
  là lỗi của chính đợt fix E3 trước (thêm biến nhưng quên cập nhật tài
  liệu). Đã thêm vào checklist `DEPLOY.md`.

**Đúng bản chất kỹ thuật nhưng phóng đại phạm vi:**
- **A2** ("`netlify deploy --prod` build local là hành vi mặc định") — đúng
  cho BẢN THÂN lệnh CLI đó, nhưng đọc `DEPLOY.md`/`README.md` thì quy
  trình deploy CHÍNH của dự án là **Import từ GitHub** (remote CI của
  Netlify), không phải CLI local. `netlify deploy --prod` chỉ xuất hiện 1
  lần duy nhất trong `DEPLOY.md`, làm bước redeploy phụ sau khi đổi env
  var — rủi ro "máy bạn ảnh hưởng bundle" có thật nhưng chỉ cho bước đó,
  không phải toàn bộ luồng deploy. Không sửa gì (không phải bug code).
- **A1 trích dẫn "§3"** — sai, §3 thật trong `DEPLOY.md` nói về
  `ALLOWED_ORIGINS`, không liên quan `npm install`/lockfile.
- **A4** (`timeout=10` là no-op trên free tier) — bản chất đúng (hard-limit
  10s luôn áp dụng bất kể config), nhưng comment thật trong `netlify.toml`
  không nói rõ "no-op" như diễn giải, chỉ giải thích lý do chọn ngưỡng
  8.5s. Không sửa gì thêm.
- **B5** ("6 provider", "~2/6 kịp thử") — "6" đúng cho `FREE_PROVIDERS`
  nhưng Premium có thể lên tới 10 (4 Premium + fallback 6 Free). "~2/6" là
  suy luận số học hợp lý (8.5s / 4s per-call), không phải số đo thật.
  Không sửa gì (đúng hướng, chỉ chưa đầy đủ).

**Không kiểm chứng được trong môi trường này** (claim về chính sách/hành vi
Netlify hiện tại, cần network/tài liệu chính thức để xác nhận — không
khẳng định đúng hay sai):
- A3 (Netlify không dùng `engines.node` để chọn build version)
- A4 phần "Pro cần request thủ công qua support cho 26s timeout"
- B4 (giới hạn 4KB env var, "Lambda compatibility mode", mốc 9/6/2026)

### Bài học lặp lại (đã nói ở mục "Ghi chú cho lần audit sau" phía trên, giờ có thêm 1 ví dụ)
`HOANTHIEN_CHANGELOG.md`'s dòng sai (H2) là ví dụ thứ 2 (sau
"sepayWebhook.js ... idempotency đúng" ở mục E) cho thấy: **tài liệu nội bộ
cũng cần verify lại bằng `grep`/đọc code thật, không mặc định đúng chỉ vì
nó đã được ghi lại từ trước.** Ngược lại, cùng file đó (dòng 97-98) cũng có
1 ghi chú ĐÚNG và hữu ích mà lẽ ra nên đối chiếu trước khi báo cáo bug #31
như một phát hiện mới hoàn toàn — nó đã tự nhận "guard nông (shallow), chỉ
chặn ở top-level" từ trước. Bug #31 vẫn đúng là cần fix (fix đã đúng), chỉ
là cách mô tả nguồn gốc lẽ ra nên ghi nhận đây là hiện thực hoá đúng 1
known-gap đã cảnh báo trước, không phải phát hiện bất ngờ.

## I. Frontend (`src/`) — lần đầu audit toàn diện "app, web" + dead code

3 lượt audit trước gần như chỉ tập trung backend (`netlify/functions/`). Lần
này quét `src/` toàn diện lần đầu — bằng script tự động (đối chiếu export/
import) để khoanh vùng, sau đó đọc từng file thật để verify. **2/3 script tự
viết có lỗi phương pháp tự phát hiện giữa chừng** (không phân biệt "dùng nội
bộ" với "chỉ import", không phân biệt "import" với "gọi thật") — bài học lặp
lại đúng nguyên tắc đã áp dụng xuyên suốt: không tin công cụ tự động, luôn
verify bằng đọc code thật trước khi kết luận hay hành động.

### I1. "Google Vision API Key" — tính năng dở dang rõ ràng nhất tìm được
- **Sai:** `SettingsPage.jsx` có field UI đầy đủ (label, input, nút Lưu/Test)
  cho "Google Vision API Key", với copy text **"Nếu không nhập, Gemini sẽ tự
  phân tích ảnh"** — ngụ ý rõ ràng nếu nhập thì Vision API được dùng thay
  thế. Nhưng `apiKeyService.js`'s `setVisionApiKey = () => {}` (no-op hoàn
  toàn) và `getVisionApiKey = () => null` (luôn null) — key không hề được
  lưu. Grep xác nhận khái niệm "vision key" **không được dùng ở bất kỳ đâu
  khác** trong toàn hệ thống (backend lẫn frontend) — kể cả nếu lưu đúng,
  không nơi nào tiêu thụ giá trị đó. User nhập, bấm lưu, tin đã cấu hình
  xong — không có gì xảy ra.
- **Fix:** ẩn field khỏi UI (xóa khối JSX render), **giữ nguyên** state
  `apiKeys.vision` + lời gọi `setVisionApiKey`/`getVisionApiKey` phía dưới
  (vô hại vì no-op) để dễ khôi phục UI nếu sau này thực sự implement
  backend. Không tự ý chọn hướng (implement thật vs xóa hẳn) — đây là quyết
  định sản phẩm, để Liam quyết. Thêm comment giải thích tại khai báo state.

### I2. `item.color` có thể là object `{primary, secondary}` — thiếu phòng ngừa gây crash thật
- **Sai:** Xác nhận qua `netlify/functions/lib/aiPrompts.js` (prompt chính
  thức của `analyzeClothing.js`, dòng "color.primary and color.secondary
  MUST be...") rằng schema AI trả về `color` là OBJECT. `analyzeClothing.js`
  hiện tại "phẳng hóa" thành string qua `closestFromList` trước khi lưu
  (dòng 274) — không tìm được nguồn nào trong code hiện tại còn ghi trực
  tiếp object vào Firestore, nên đây là rủi ro với **dữ liệu cũ tồn đọng**
  (item tạo từ phiên bản code trước khi có bước phẳng hóa), không phải lỗi
  đang tiếp diễn. Nhưng hậu quả nếu xảy ra là nghiêm trọng — xác nhận qua
  đọc code thật, không phải lý thuyết:
  - `WardrobePage.jsx` (2 chỗ) render `{item.color}` trực tiếp → React throw
    "Objects are not valid as a React child" → `ErrorBoundary` bắt được
    nhưng toàn trang hiện màn hình lỗi thay vì tủ đồ.
  - `ragService.js` (2 chỗ) gọi `.toLowerCase()` trên `item.color` → nếu là
    object, `||` không cứu được (object truthy) → **TypeError, crash toàn
    bộ `retrieveRelevantItems()` → crash tính năng chat Hạ Vy** (không chỉ
    ảnh hưởng 1 màn hình, mà bất kỳ lúc nào RAG cần tìm item liên quan).
  - `ragService.js` (1 chỗ, `serializeForPrompt`) không crash nhưng in
    `"màu [object Object]"` vào prompt gửi AI — dữ liệu rác.
  - `StyleAnalysisPage.jsx`'s `colorData` dùng `i.color` làm key object —
    JS tự convert thành `"[object Object]"`, gộp sai toàn bộ biểu đồ màu.
- **Fix:** thêm `getColorString(color)` dùng chung (`wardrobeService.js`) —
  chuẩn hóa mọi input (string, object `{primary,...}`, null/undefined) về
  string an toàn. Áp dụng ở cả 4 vị trí trên. Đồng bộ luôn `AIInsight`'s
  logic tương đương (đã đúng từ trước, chỉ đổi sang dùng chung 1 nguồn).

### I3. CSP thiếu `cdn.jsdelivr.net` — tính năng "chia sẻ ảnh thống kê" luôn fail
- **Sai:** `StyleAnalysisPage.jsx`'s `useShare` dynamic-import `html2canvas`
  từ `https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/...` — domain hoàn
  toàn thiếu trong `netlify.toml`'s `script-src`. Đúng pattern đã gặp ở E17
  (gstatic.com bị chặn cho service worker) — domain thiếu khiến tính năng
  chết âm thầm, chỉ lộ ra khi thử dùng thật trên production.
- **Fix:** thêm `https://cdn.jsdelivr.net` vào `script-src`.

### I4. `NotificationBell.jsx` — component hoàn chỉnh nhưng đã bị thay thế, không còn dùng
- **Sai:** Component dropdown thông báo đầy đủ tính năng (polling adaptive,
  mark-read, delete, navigate) nhưng **0 nơi import** — xác nhận qua
  `App.jsx`'s routing + `BottomNav.jsx` đã có sẵn tab "Thông báo" (bell icon
  + badge unread) dẫn thẳng tới `/notifications` (`NotificationsPage.jsx`,
  route hoạt động thật). Đây không phải tính năng dở dang mà là code đã bị
  **thay thế** bởi 1 UI pattern khác đang chạy tốt, quên xóa.
- **Fix:** xóa file. Đã verify 2 lần độc lập (script tự động + grep thủ
  công) trước khi xóa, không đụng `ToastNotification.jsx` (file khác trong
  cùng thư mục, đang dùng thật ở 13 nơi).

### I5. `applyTypeMapping()` — export nhưng chưa từng được gọi thật
- **Sai:** `CategoryClothingForm.jsx` import `applyTypeMapping` từ
  `typeMapping.js` nhưng không gọi — logic tương đương bị viết tay trùng
  lặp trong `handleCustomTypeChange` (set từng field riêng lẻ thay vì gọi
  hàm). Grep xác nhận `applyTypeMapping` chỉ xuất hiện ở dòng khai báo và
  dòng import — 0 lời gọi thật ở bất kỳ đâu. Đã verify không thiếu field
  nào khi dùng cách viết tay (đặc biệt `display_name` — vẫn đủ vì lấy trực
  tiếp từ `match` object có sẵn field này).
- **Fix:** xóa hàm khỏi `typeMapping.js`, xóa import không dùng ở
  `CategoryClothingForm.jsx`. Các export khác trong cùng file
  (`getSuggestion`, `findTypeMatch`, `CATEGORY_DEFAULT_TYPES`,
  `FOOTWEAR_DEFAULT_SHOE_FORM`, `TYPE_ALIAS_MAP`) đều đang dùng thật, không
  đụng tới.

### I6. Linh tinh — sửa nhanh, không cần quyết định gì thêm
- **Version hiển thị sai:** `SettingsPage.jsx` hardcode "v2.1.0" trong khi
  `package.json` thật là 2.2.9. Fix: import `version` từ `package.json`
  (Vite hỗ trợ import JSON trực tiếp) thay vì hardcode — tự động đúng mãi
  mãi. *Chưa tự build được để verify 100% cú pháp import này chạy đúng
  trong môi trường audit — đây là hành vi chuẩn của Vite/esbuild nhưng cần
  xác nhận khi build thật.*
- **`SkeletonCard.jsx`:** import `React` không dùng (JSX transform mới
  không cần) — xóa.
- **`FavoritesPage.jsx`'s `handleUnfav` rollback:** khi bỏ yêu thích lỗi,
  logic cũ chèn lại outfit dựa vào so sánh `outfit.id > outfit.id` (Firestore
  document ID — chuỗi ngẫu nhiên, không liên quan match%/thời gian) để
  "đoán" vị trí — không đảm bảo đúng thứ tự gốc. Fix: lưu `originalIndex`
  trước khi xóa optimistic, dùng chính index đó để chèn lại khi rollback.

### Đã kiểm tra kỹ, xác nhận KHÔNG có bug (để khỏi phải soi lại)
- `AddClothingModal.jsx`: 2 lần gọi `consume()` cho "Phân tích Chi tiết" là
  đúng thiết kế (2 API call riêng: `analyzeClothing` +
  `enhanceClothingAnalysis`), không phải đếm nhầm.
- `MBQRPayment.jsx`: thiếu nhánh xử lý status `expired` ở `onSnapshot`
  listener, nhưng hệ thống tự phục hồi đúng khi trạng thái cuối cùng chuyển
  `completed` (không có `else` chặn các case khác) — không phải bug thật,
  chỉ là UX dư thừa nhỏ (UI đã tự hiện "timeout" ở phút 15, trước khi
  backend đánh dấu `expired` ở phút 20).
- `mbBankService.js`: query composite (`userId+packageId+status+orderBy
  createdAt`) có index đúng sẵn trong `firestore.indexes.json` (dòng
  117-138) — ban đầu nghi thiếu index, verify lại thì đã có.
- `mbBankService.js`/`sepayWebhook.js`: client tự set `amount`/`packageId`
  trong Firestore doc `transactions` không phải lỗ hổng — giá được xác thực
  server-side qua `PACKAGES` map cứng trong code, không tin field client
  gửi (đúng thiết kế đã ghi nhận ở mục B trước đó).
- `GiftCodeInput.jsx`, `AuthPage.jsx`, `HomePage.jsx`, `NotificationsPage.jsx`,
  `ErrorBoundary.jsx`: đọc kỹ, không tìm thấy bug.

### Chưa đọc — ngoài phạm vi lượt audit này
### I7. `notifications` collection — BUG NGHIÊM TRỌNG NHẤT toàn bộ đợt audit "app, web"
- **Sai:** `firestore.rules` có `allow create: if false` cho `notifications`
  (comment ghi rõ "server only" — đúng ý đồ ban đầu). Nhưng grep xác nhận
  **backend không có bất kỳ nơi nào ghi vào collection này** — chỉ 2 chỗ
  ĐỌC (`exportUserData.js`, `getNotifications.js`). Kết quả: collection
  `notifications` **không có cách nào được tạo ra từ cả 2 phía** — client
  bị rules chặn, server chưa từng viết phần tạo. `checkDailySuggestion`
  (gọi mỗi lần `App.jsx` load) và cả 4 template trong
  `notificationTemplates.js` (`notifyOutfitCreated`, `notifyRewardReceived`,
  `notifyOutOfGenerations`, `notifyAddMoreClothes` — xác nhận cả 4 ĐỀU
  được gọi thật từ `OutfitsPage.jsx`) **luôn thất bại âm thầm** (chỉ
  `console.warn`, không ai thấy) kể từ khi rules này có hiệu lực. Toàn bộ
  hệ thống thông báo trong app (khác FCM push, đây là notification hiển thị
  ở `/notifications`) hoàn toàn chết — `NotificationsPage.jsx` (đã audit,
  logic đúng) luôn hiện "Không có thông báo" không phải vì user chưa có gì,
  mà vì hệ thống không thể tạo được thông báo nào.
- **Fix:** sửa rules cho phép client tự tạo notification cho CHÍNH MÌNH
  (`request.resource.data.userId == request.auth.uid`), bắt buộc
  `isRead == false` lúc tạo (chỉ được đổi qua update sau). An toàn vì
  notification chỉ hiển thị cho chính chủ, không phải dữ liệu tài chính/
  nhạy cảm, không gửi được cho user khác. Cân nhắc viết thêm backend
  function để server tạo (đúng ý đồ ban đầu) thay vì client tự tạo — nhưng
  chọn cách nhanh nhất khớp với code client đã viết sẵn đầy đủ, không cần
  xây thêm 1 endpoint mới cho việc này. Thêm 4 test regression vào
  `tests/integration/firestoreRules.test.js` (self-create, chặn giả mạo uid
  khác, chặn isRead=true lúc tạo, xác nhận update vẫn chỉ giới hạn field
  isRead).

### I8. `CreditBadge.jsx` tooltip — thông tin sai cho user
- **Sai:** Tooltip "Kiếm thêm credit" liệt kê "Xem quảng cáo: +5" — nhưng
  `grantBonusGeneration.js` (hàm THẬT được `RewardedAd` gọi khi xem quảng
  cáo) có `BONUS_AMOUNT = 2` (không phải 5), và quan trọng hơn: hàm này
  **hoàn toàn không đụng tới `users/{uid}.credits`** (thứ hiển thị trên
  chính badge này) — nó chỉ giảm `used` trong `rate_limits` (lượt tạo
  outfit, field khác hẳn). User xem quảng cáo xong, số trên badge không hề
  đổi — đúng như thiết kế thật, nhưng tooltip lại hứa hẹn sai.
- **Fix:** bỏ dòng "Xem quảng cáo: +5" khỏi tooltip này — không sửa thành
  số đúng vì vấn đề cốt lõi là SAI FIELD (credit chat Hạ Vy vs lượt tạo
  outfit), không phải sai số.

### I9. Scaffolding chưa nối — cùng 1 pattern lặp lại nhiều nơi trong dự án, không tự sửa
Trong lúc audit, tìm thêm 3 trường hợp "đã viết đầy đủ nhưng chưa nối vào
luồng chính" — cùng dạng đã gặp ở `colorTheory.js`/`remoteConfig.js` (mục G
trước, đã xác nhận là scaffolding có ghi chú chủ đích) và Vision API Key
(I1). Khác I1 (có bằng chứng lừa dối UI rõ ràng, đã sửa ngay), 3 trường hợp
dưới đây KHÔNG có UI nào hiển thị sai lệch cho user — chỉ là code chết
lặng lẽ, mức độ ưu tiên thấp hơn, liệt kê để Liam tự quyết có cần nối vào
hay xoá:
- `creditService.js`'s `deductCredits()` — 0 caller trong `src/`. Backend
  `netlify/functions/deductCredits.js` vẫn tồn tại và hoạt động đúng (đã tự
  audit/sửa ở E7) — không phải code hỏng, chỉ là không còn client nào gọi
  sau khi Hạ Vy chat chuyển sang server-side atomic (E7). Có thể là scaffolding
  cho roadmap credit-based tương lai cho các tính năng khác
  (`generate_outfit`, `remove_background`... hiện dùng rate-limit, không
  phải credit).
- `creditService.js`'s `CREDIT_GRANTS.invite_friend`/`watch_ad` — chỉ định
  nghĩa giá trị, backend `grantCredits.js` chỉ support `daily_login`/
  `first_upload`. Không có UI "mời bạn" hay nút "xem quảng cáo nhận credit
  chung" nào gọi 2 type này — khác `RewardedAd`/`grantBonusGeneration.js`
  (đã hoạt động, nhưng cấp LƯỢT TẠO OUTFIT, không phải credit chung). Rất
  có thể đây là ý tưởng cũ đã bị thay thế bởi cách tiếp cận khác
  (`grantBonusGeneration`), không phải "sắp triển khai".
- `emailService.js`'s `sendOutfitCreatedEmail()` — 0 caller trong `src/`,
  và backend `netlify/functions/sendOutfitCreatedEmail.js` cũng không được
  trigger từ bất kỳ backend nào khác. Cả 2 phía đều hoạt động đúng (không
  phải bug logic), chỉ chưa từng được nối vào `OutfitsPage.jsx` sau khi tạo
  outfit thành công.
- (Mức thấp hơn nữa, chỉ ghi chú) `analyticsService.js`'s
  `EVENTS.CREDIT_GRANTED`/`CREDIT_DEDUCTED` — định nghĩa nhưng không có
  wrapper `trackXxx()` nào dùng. Chỉ ảnh hưởng dữ liệu phân tích, không
  phải chức năng chính.

### Đã đọc thêm, xác nhận sạch (không có bug)
`OutfitFeedbackBar.jsx`, `OutfitEditor.jsx` (1 điểm rất nhỏ, không đủ chắc
chắn là bug: version chip không có `onClick`, có thể là thiết kế chủ ý),
`AdManager.jsx`/`RewardedAd`, `Onboarding.jsx`, `PWAInstallPrompt.jsx`,
`SupportAdBlock.jsx`, `backgroundRemovalService.js`, `lastActiveService.js`,
`emailService.js` (logic sạch, chỉ chưa được gọi — xem I9),
`errorMessages.js`, `notificationTemplates.js` (logic sạch, giờ hoạt động
lại nhờ fix I7). Toàn bộ danh sách "chưa đọc" liệt kê ở cuối lần audit
trước đã đọc hết trong lượt này.






