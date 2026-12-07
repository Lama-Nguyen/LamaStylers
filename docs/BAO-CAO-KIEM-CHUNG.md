# BÁO CÁO KIỂM CHỨNG — Lama Stylers v3.1.0 (Vercel + Supabase + Upstash Vector)

Ngày kiểm chứng: 2026-11-29. Thư mục:
`~/workspace/your_files/phan-tich-lamastyler-hoan-chinh/lamastyler-vercel-supabase-upstash/`
> Mục 1–14 ghi lại v3.0.0 (Weaviate); mục 15 ghi thay đổi v3.1.0
> (Weaviate → Upstash Vector, WeatherAPI → Open-Meteo) và kiểm chứng lại.
Base: `lamastyler-supabase-fixed/` (v2.2.9 đã migrate Supabase). Prompt gốc:
`~/workspace/user/files/PROMPT-THIET-KE-LAI-LAMA-STYLERS.md` + sửa đổi của Tyler
(2026-11-29 20:55): **loại bỏ hoàn toàn Firebase, chuyển sang Supabase**.

## 1. Kết quả gate (prompt mục 9) — chạy thật, không bịa

| Gate | Lệnh / cách kiểm chứng | Kết quả |
|---|---|---|
| Typecheck strict | `npm run typecheck` (`tsc --noEmit`, tsconfig strict, `api/` only) | **PASS** — exit 0, 0 lỗi (lúc chuyển TS từng có 247 lỗi strict, đã sửa hết) |
| Lint | `npm run lint` (`eslint api src tests`, ESLint 9 + typescript-eslint) | **PASS** — exit 0, **0 errors, 0 warnings** (đã sửa ~42 lỗi lint thật: dead code FAL, unused vars, empty catch, prefer-const; đã thêm `globals` + `typescript-eslint` vào devDependencies) |
| Unit test | `npm run test:unit` (vitest) | **PASS** — 19 file, **71/71 test** |
| Integration test | `npm run test:integration` (vitest) | **PASS** — 1 file, **6/6 test** (test RLS Supabase mới, xem mục 2) |
| Build | `npm run build` (vite, 7.12s) | **PASS** — nhưng còn cảnh báo chunk chính 533KB > 500KB (có từ trước, chưa tách chunk) |
| SQL parse | `pglast.parse_sql` (venv /tmp/pgvenv) | **PASS** — 01_schema.sql 82 stmt, 02_rls.sql 68 stmt, 03_storage.sql 10 stmt, 05_community.sql 40 stmt |
| Smoke test local | `vite preview` + curl | **PASS** — index 200 (13.8KB), title "Lama Stylers", `havy_happy.png` 200 |
| Grep Firebase/Sentry/Netlify | `grep -ri "firebase\|firestore\|sentry\|netlify\|pgvector\|match_items\|semanticRag"` trên `api/ src/ tests/ *.sql *.json` + config + `index.html` + `vercel.json` + `.env.local.example` | **0 kết quả** (rỗng) |
| Grep Supabase (đối chứng) | `grep -ri supabase` trên `api/ src/` | **437 kết quả** — Supabase dùng khắp nơi |
| Grep Weaviate (đối chứng) | `grep -ri weaviate` trên `api/ src/ .env.local.example` | **59 kết quả** |
| Playwright E2E | — | **CHƯA CHẠY** — không có preview deploy + không có Supabase/Weaviate thật (xem mục 6) |
| k6 (500 VU, 15 phút) | — | **CHƯA CHẠY** — cần endpoint thật đang chạy |
| Lighthouse / axe-core | — | **CHƯA CHẠY** — cần preview deploy; chỉ có smoke test local ở trên |
| Vercel preview smoke | — | **CHƯA CHẠY** — chưa deploy |
| Cron / background job trên preview | — | **CHƯA CHẠY** — chưa deploy; workflow keep-alive Supabase có sẵn (`.github/workflows/supabase-keepalive.yml`) |

## 2. Firebase — ĐÃ HẾT (kèm bằng chứng)

- Xóa: `firestore.rules`, `firebase.json`, `firestore.indexes.json`, `backup-firebase/`,
  `firebase-functions/`, `cf-workers/`, `firestore-debug.log`, `tests/integration/firestoreRules.test.js`,
  4 test integration cũ dựa trên Firebase Emulator (không chuyển được — viết lại là viết lại toàn bộ,
  xem mục 6), `tests/unit/semanticRag.test.js`, hàm `save/load/clearGeminiKeyToFirestore`
  (đổi tên thành `save/load/clearGeminiKey`, chỉ localStorage), cột DB `firestore_id` → `legacy_id`
  (đổi cả trong `01_schema.sql` và `api/generateOutfits-background.ts`; chưa có DB thật nên đổi an toàn).
- Sửa: mọi comment/chuỗi nhắc Firebase/Firestore trong code chạy (kể cả `src/services/giftCodeReceipt.js`
  từng ghi sai "Firestore remains the durable source of truth" → Supabase), `public/sw.js`,
  `src/hooks/useAuth.jsx`, `src/services/*.js`, `02_rls.sql`, `01_schema.sql`, `vitest.config.js`.
- Bằng chứng: grep ở mục 1 = **0 kết quả** trong code chạy.
- Chỉ còn nhắc tới ở 3 chỗ được phép, đều là lịch sử/ghi chú, không phải code chạy:
  `archive/legacy-docs/` (17 file doc cũ), `archive/pgvector/04_embeddings.sql`,
  `docs/adr/02-supabase-replaces-firebase.md`, và `README.md` (câu "Firebase, Netlify, Sentry đã loại bỏ hoàn toàn").

## 3. Sentry — ĐÃ HẾT

- Xóa: `@sentry/node`, `@sentry/react` khỏi `package.json`; `src/lib/sentry.js`;
  `netlify/functions/lib/sentry.js` (cùng cả thư mục `netlify/`); mọi `SENTRY_*` env.
- Gỡ tích hợp: `src/main.jsx`, `src/components/ErrorBoundary.jsx` (giờ `console.error`),
  `api/_lib/logger.ts` viết lại thành logger JSON có cấu trúc (console, `logAPIError` giữ đếm lỗi
  in-memory + cảnh báo Telegram khi > 3 lỗi/giờ, không gửi ra dịch vụ ngoài).
- Bằng chứng: grep `sentry` trong code chạy = 0 (mục 1).

## 4. Netlify — ĐÃ HẾT

- Xóa: `netlify.toml`, thư mục `netlify/` toàn bộ, `@netlify/functions` khỏi `package.json`,
  script dev dùng netlify-cli, `api/_lib/vercelBridge.js` (wrapper cũ).
- Chuyển: 32 handler `netlify/functions/*.js` → 39 file `api/*.ts` native Vercel `(req, res)`,
  29 file lib → 32 file `api/_lib/*.ts`. **Không còn file `.js` nào trong `api/` (0 file)**.
- Bridge giả lập event: bản backend đầu tiên dùng `api/_lib/httpAdapter.ts` (dịch req Vercel sang
  event kiểu cũ `httpMethod/queryStringParameters/isBase64Encoded`) — **đã xóa và viết lại**:
  4 handler dùng nó (`cleanupTrigger`, `exportUserData`, `sendFeedback`, `sepayWebhook`) giờ dùng
  `api/_lib/http.ts` với context Vercel thuần (`method`, `headers` lowercase, `query`, `bodyText`,
  `rawBody`, `clientIp`); `sepayWebhook` vẫn giữ `bodyParser: false` + đọc raw body từ stream để
  verify HMAC. Grep `httpAdapter|buildEvent|legacyHandler|isBase64Encoded|queryStringParameters|requestContext|x-nf-client` trong `api/` = 0.
- `vercel.json`: `functions: {"api/*.ts": {"maxDuration": 60}}`, CSP đã dọn (không còn domain
  firebase/sentry), thêm `https://*.weaviate.cloud` vào `connect-src`.
- Bằng chứng: grep `netlify` trong code chạy = 0 (mục 1).

## 5. Weaviate thay pgvector — XONG CODE, CHƯA TEST LIVE

- `api/_lib/weaviate.ts`: fetch thuần (không thêm dependency), env `WEAVIATE_URL` + `WEAVIATE_API_KEY`,
  collection `LamaStylersItem`, vectorizer `none`, `ensureCollection` / `upsertItem` / `deleteItem` /
  `searchSimilar` (nearVector + filter theo userId/kind, timeout 8s + retry 1 lần),
  `embedTexts` (Gemini `text-embedding-004`, 768 chiều) / `embedAndUpsertItem`.
- `api/backfillWeaviate.ts`: tối đa 20 item/lần, lỗi từng item không dừng lô, chạy lại idempotent
  (vector giờ nằm ở Weaviate, không còn cột embedding trong Postgres).
- `api/havySuggestOutfit.ts`: dùng `searchSimilar` qua Weaviate; **fallback bắt buộc đã có** —
  Weaviate lỗi/timeout/thiếu env → `api/_lib/ragFallback.ts` đọc trực tiếp tối đa 200 món từ
  Supabase (lọc cứng + chấm điểm từ khóa) rồi mới tới client context.
- Đã xóa: `api/backfillEmbeddings.ts`, `api/_lib/semanticRag.ts`, `match_items` RPC không còn được gọi;
  `04_embeddings.sql` chỉ còn trong `archive/pgvector/` với ghi chú, không được dùng.
- Số liệu gói free (đã kiểm chứng qua docs Weaviate, ghi trong `docs/adr/03-weaviate-rag.md`):
  100.000 object, 1 cluster, 1 collection, 3 tenant, embedding 2.000 req/ngày,
  Query Agent 1.000 req/tháng, cluster tạm dừng sau 7 ngày không dùng.
- **CHƯA TEST LIVE**: không có Weaviate Cloud project/key thật — `ensureCollection`/`searchSimilar`
  chưa từng chạy với server thật.

## 6. TypeScript strict — XONG LỚP `api/`, FRONTEND VẪN JS

- Xong: toàn bộ `api/` (39 handler + 32 lib, gồm cả `api/_lib/http.ts` mới) là TypeScript strict
  (`tsconfig.json` strict, `noImplicitAny`, `skipLibCheck`), `tsc --noEmit` exit 0.
- Chưa xong: **frontend `src/` vẫn là JavaScript/JSX** (70 file `.js/.jsx`) — TS strict chỉ bao `api/`.
  Lý do: chuyển cả frontend sang TS trong một lượt là việc lớn (kiểu cho toàn bộ component/service),
  đã ưu tiên backend + hub + verification. Không báo "xong TS" — ghi rõ ở đây.
- `package.json` v3.0.0: thêm `typescript`, `@types/node`, `eslint`, `@eslint/js`, `globals`,
  `typescript-eslint`; script `typecheck`, `lint`, `test`, `test:unit`, `test:integration`, `build`, `dev`, `dev:api`.

## 7. Hub cộng đồng — XONG CODE + SQL, CHƯA TEST LIVE

- SQL mới `05_community.sql` (40 stmt, parse OK): 6 bảng `community_posts`, `community_post_items`,
  `community_likes`, `community_saves`, `community_reports`, `community_comments` + RLS
  (ai cũng đọc bài `approved`, chỉ chủ bài sửa/xóa; likes/saves/reports/comments chỉ API server ghi,
  số đếm chỉ server cập nhật). Cần chạy **sau** `01_schema.sql` (dùng hàm `set_updated_at()` của file 01).
- API mới `api/communityFeed.ts`, `communityPost.ts`, `communityLike.ts`, `communitySave.ts`,
  `communityComment.ts`, `communityReport.ts` (đều qua `withAuth`, kiểm tra quyền sở hữu ở server):
  đăng bài từ outfit (chọn outfit, tiêu đề ≤ 120 ký tự, tags, thêm món bằng keyword — keyword chứa
  `http`/`www.`/`://` → 400, không dán link tự do); feed 3 lọc Mới nhất/Nổi bật/Đã lưu
  (cursor theo `created_at`); thích/lưu toggle, đếm lại từ bảng; bình luận 1–500 ký tự đã sanitize;
  báo cáo 1 user/bài, đủ 3 reports → bài `hidden` chờ admin; response luôn kèm
  `affiliate_note: "Bài có liên kết tiếp thị"`; nút Mua dùng `api/go.ts`, link affiliate chỉ từ env
  `AFFILIATE_SHOPEE_TEMPLATE`/`AFFILIATE_LAZADA_TEMPLATE`, không hardcode.
- Frontend: `src/services/communityService.js` + `src/pages/CommunityPage.jsx` (feed 3 lọc, composer,
  like/save/comment/report, ghi chú affiliate không tắt được) + BottomNav thay tab Yêu thích bằng tab
  Cộng đồng (route `/community`, giữ `/favorites` để tương thích).
- Kiểm duyệt tự động: tiêu đề rỗng → 400; tiêu đề chứa từ tục/rác hoặc > 120 ký tự → `status='rejected'`,
  còn lại `approved`. Ảnh: ghi chú EXIF trong code (client xóa trước khi upload).
- **Chưa làm / chưa kiểm chứng**: SQL chưa chạy trên Supabase thật; API hub chưa gọi thử end-to-end;
  phân trang filter "Nổi bật" sort theo `likes_count` nhưng cursor theo `created_at` nên có thể
  bỏ sót/trùng khi like thay đổi giữa các trang (ghi chú, chấp nhận được ở quy mô hiện tại).

## 8. Test RLS Supabase (thay test Firestore rules cũ)

- File mới `tests/integration/supabaseRls.test.js` (6 test, PASS): kiểm tra tĩnh `02_rls.sql` +
  `05_community.sql` có đủ policy (bật RLS trên `clothing_items`/`outfits`/`profiles`/`transactions`,
  chặn truy cập chéo `auth.uid() = user_id`, không policy INSERT/UPDATE nào cho phép authenticated
  tự ghi `credits`/`is_premium`/`status`, likes/saves/reports chỉ server ghi, đủ 3 reports thì ẩn bài).
- **Test RLS live trên Supabase thật CHƯA có** — cần project thật (chưa có).
- 4 test integration cũ (`grantCredits`, `redeemGiftCodeRace`, `sendFeedbackPersistence`,
  `sepayWebhookRace`) đã xóa, không chuyển được: chúng dựa vào Firebase Emulator +
  `admin.firestore()` + `FIREBASE_SERVICE_ACCOUNT` + event Netlify, trong khi handler hiện tại
  chạy bằng Supabase/`withAuth`; viết lại thành Supabase mock là viết lại toàn bộ test.
  Tổng test hiện tại: **77 (71 unit + 6 integration)**, so với 80/80 ở bản base (bớt test
  `semanticRag` đã xóa + 4 integration cũ, thêm 6 test RLS mới).

## 9. Xung đột prompt vs quyết định trước đây của Tyler — đã xử lý

| Xung đột | Quyết định (Tyler thắng) |
|---|---|
| Prompt giữ Firebase / "Supabase: Không dùng" | **Supabase hoàn toàn** (Tyler 2026-11-29 20:55) — xem mục 2 |
| Prompt khôi phục email (Resend) | **Resend VẪN GỠ** — SePay premium tạo notification trong app, không gửi email |
| Prompt tách nền (FAL) | **FAL removeBackground VẪN GỠ** — trả phí, không có free tier; code chết còn sót (`WardrobePage`, `AddClothingModal`) đã dọn trong đợt lint này |
| Prompt giới hạn Hạ Vy 200 từ | **KHÔNG giới hạn** — prompt giữ câu "không giới hạn số từ" (`api/havySuggestOutfit.ts:86`); chỉ giới hạn tin nhắn người dùng 2000 ký tự |
| Prompt 5 nhóm đồ | **7 nhóm đồ** (thêm `dresses`, `outerwear`) |
| Prompt missions cơ bản | **Missions tuần + streak** (giữ nguyên từ bản base) |
| Prompt bottom nav 6 tab | **6 tab, tab Cộng đồng thay tab Yêu thích** (Yêu thích gộp vào Cộng đồng, lọc Đã lưu) |
| Prompt RAG pgvector | **Weaviate Cloud free** (theo prompt mục 5, thay pgvector) |
| Prompt Vercel Pro / maxDuration 60 | **Ghi rõ trong ADR 07**: `maxDuration: 60` chỉ có trên Vercel Pro/Fluid; **Hobby giới hạn 10s**. Tyler CHƯA quyết định mua Pro — bắt đầu bằng Hobby, nâng cấp khi function AI chạm 10s |

## 10. Các quyết định khác được giữ

- UI Atelier (mận sậm + vàng champagne), token CSS, không màu cứng trong JSX; đúng 5 ảnh Hạ Vy gốc
  (`havy_happy/love/panic/thinking/confused.png`); khóa cứng Hạ Vy (chỉ tư vấn thời trang, từ chối
  lịch sự câu ngoài thời trang, không y tế/pháp lý/tài chính, không code/toán).
- Affiliate Shopee + Lazada qua env template, chưa có link thật thì ẩn nút Mua (hiện chưa có link thật).
- Cộng đồng mặc định công khai sau kiểm duyệt tự động; chi phí AI giữ free (Gemini free);
  dữ liệu cũ: chưa có Supabase project thật nên chưa migrate dữ liệu thật.
- Yêu cầu tối cao không đổi: mọi thứ free, không cần thẻ, thoải mái cho 100 user. Không thêm dịch vụ trả phí.
  Không commit secret; `.env.local.example` chỉ có tên + placeholder.

## 11. Rủi ro còn lại và phần chưa làm

1. **Chưa kiểm chứng live**: không có project Vercel/Supabase/Upstash thật → login/lưu đồ/HaVy/Upstash/
   hub end-to-end, RLS live, backfill Upstash — đều CHƯA được test thật.
   Cần tạo project, chạy SQL 01 → 02 → 03 → 05, set env (Supabase/Upstash/Gemini/Cloudinary/SePay/
   affiliate/Telegram/CLEANUP_SECRET theo `.env.local.example`), rồi test lại.
2. **Vercel Hobby giới hạn 10s** cho function, trong khi `maxDuration: 60` và timeout server 50s
   cần Pro/Fluid. Trên Hobby, các tác vụ AI dài (analyze/outfit) có thể bị cắt ở 10s.
3. **Frontend vẫn JS** (mục 6) — TS strict chỉ xong lớp `api/`.
4. **Main chunk 533KB > 500KB** — build vẫn cảnh báo, chưa tách chunk (có từ trước).
5. **Background job chưa chuyển sang Vercel Background Functions/Queues chính thức** — vẫn là
   Postgres job + polling (giữ nguyên từ bản base).
6. **Upstash Vector không còn vấn đề ngủ sau 7 ngày** (mục 15) — rủi ro
   "Weaviate free suspend sau 7 ngày không dùng" đã hết cùng với Weaviate.
7. **Cloudinary free 25 credits/tháng** — cần sửa double upload (analyze rồi save) như đã ghi ở bản base;
   chưa làm trong đợt này.
8. **2 mã gift DEV_* trong code thật** (đã báo Tyler trước đó) — cần đổi/hủy trên server vì source đã chia sẻ.
9. **Affiliate**: Tyler chưa đăng ký Shopee/Lazada Affiliate → chưa có link thật; level-3 auto-link
   cần Shopee Affiliate Open API AppId/Secret (chưa có).
10. **E2E/k6/Lighthouse/axe-core/Vercel preview smoke** chưa chạy (mục 1) — cần deploy preview trước.
11. **Dữ liệu cũ**: chưa migrate (không có project thật); user email sẽ cần reset mật khẩu 1 lần khi
    chuyển (đã ghi trong migration pack); giữ Firebase chạy song song 2 tuần sau khi chuyển — **nay
    Firebase đã gỡ khỏi code, nên bước "chạy song song" chỉ còn ý nghĩa với dữ liệu, không còn code cũ để chạy**.
12. `firestore-debug.log` còn trong `.gitignore` (dòng legacy, vô hại).
13. Cảnh báo Node khi chạy lint: `eslint.config.js` là ESM nhưng `package.json` không có
    `"type": "module"` — chỉ là warning hiệu năng, không ảnh hưởng kết quả.

## 12. Tài liệu kiến trúc (ADR)

`docs/adr/`: 01-architecture, 02-supabase-replaces-firebase, 03-weaviate-rag (đã thay thế),
04-long-ai-tasks, 05-community-data-model, 06-ai-cost-control, 07-vercel-plan,
08-upstash-vector-rag.

---

## 13. Bổ sung 29/11/2026 — Tách nền miễn phí chạy trên trình duyệt (thay FAL)

### Đã thêm gì
- Thư viện `@imgly/background-removal` 1.7.0 (MIT) — AI tách nền chạy bằng
  ONNX/WebAssembly ngay trên trình duyệt. Không server, không API key,
  không biến môi trường, không upload ảnh đi đâu. **FAL / remove.bg / mọi
  API tách nền trả phí đều KHÔNG được đưa lại.**
- `src/services/backgroundRemovalService.js` (viết lại từ stub báo lỗi FAL):
  `removeBackgroundLocal(file, { onProgress, loader, timeoutMs })` — dynamic
  `import()` lazy (không nặng bundle ban đầu), model `isnet_quint8`,
  output PNG trong suốt, timeout toàn bộ 180s, **không bao giờ throw**:
  lỗi luôn trả `{ success: false, error }` bằng tiếng Việt để UI giữ ảnh gốc.
  Tiến trình map từ thư viện: `fetch:*` → "Đang tải model lần đầu...",
  `compute:*` → "Đang tách nền...". Có `isBackgroundRemovalSupported()`
  (cần WebAssembly) và alias `removeBackground` giữ tên cũ.
- `src/components/wardrobe/AddClothingModal.jsx`: nút "✂️ Tách nền (miễn phí)"
  ở bước ANALYZE và DETAILS (sau khi chọn ảnh); trạng thái tiếng Việt theo
  tiến trình; khi xong thì preview + file upload đổi thành ảnh PNG đã tách
  nền (upload lên Cloudinary như bình thường); badge "Đã tách nền" + nút
  "↩ Giữ ảnh gốc" để hoàn tác; lỗi thì báo thân thiện + nút "Thử tách nền lại",
  ảnh gốc luôn được giữ để vẫn thêm đồ được. Ảnh mới chọn sẽ reset trạng thái.
- `src/pages/TermsOfServicePage.jsx`: bỏ nhắc fal.ai — tách nền xử lý ngay
  trên thiết bị, không gửi ảnh đi đâu.
- `src/pages/WardrobePage.jsx`: dọn khối comment + code chết về nút tách nền
  FAL đã ẩn trong modal chi tiết (không render gì).

### File đổi
`package.json`, `package-lock.json` (thêm `@imgly/background-removal` 1.7.0
+ 22 package phụ thuộc: `onnxruntime-web`...), `src/services/backgroundRemovalService.js`,
`src/components/wardrobe/AddClothingModal.jsx`, `src/pages/TermsOfServicePage.jsx`,
`src/pages/WardrobePage.jsx`, `tests/unit/backgroundRemovalService.test.js` (mới),
`README.md`, file này.

### Kiểm chứng thật (chạy ngày 29/11/2026)
| Gate | Kết quả |
|---|---|
| `npm run typecheck` | PASS, exit 0 |
| `npm run lint` | PASS, exit 0, 0 errors, 0 warnings (chỉ còn warning Node về `"type": "module"` có từ trước) |
| `npm test` (unit + integration) | PASS — **80 unit + 6 RLS integration = 86 test** (thêm 9 test mới cho service tách nền, mock loader, không cần trình duyệt/WASM thật) |
| `npm run build` | PASS, 10.14s — onnxruntime tách thành chunk lazy riêng (`ort.bundle.min` ~399KB, `ort-wasm-simd-threaded.jsep.wasm` ~23.9MB emit vào `dist/assets`); chunk chính `index` vẫn 533KB như trước (cảnh báo cũ) |

### Giới hạn đã biết
1. **Lần đầu dùng nặng**: tải model `isnet_quint8` ~40MB từ staticimgly.com
   + file WASM onnxruntime ~24MB từ chính Vercel (đã emit vào `dist/assets`) —
   tổng ~64MB lần đầu, trình duyệt cache lại nên các lần sau nhanh. Mạng yếu
   có thể quá timeout 180s → lỗi thân thiện, giữ ảnh gốc.
2. **Chậm trên máy yếu**: tách nền chạy trên CPU/WASM của máy user; điện thoại
   đời thấp có thể mất 10–30s/ảnh. Đã có tiến trình + timeout, nhưng **chưa test
   trên điện thoại thật**.
3. **Chất lượng kém FAL một chút** ở viền tóc/lông, vải mỏng, nền phức tạp
   (model quint8 là bản nhẹ nhất; model `isnet_fp16` mặc định nặng ~80MB, chất
   lượng cao hơn — có thể đổi bằng 1 dòng `BG_REMOVAL_MODEL` nếu Tyler muốn).
4. **Đã test end-to-end ngày 29/11/2026** (xem `docs/BAO-CAO-E2E.md`):
   40 test Playwright, 34 PASS, 6 FAIL (3 vấn đề × 2 viewport). Riêng luồng
   tách nền: nhánh lỗi kiểm chứng OK (báo lỗi thân thiện sau 313ms, giữ ảnh
   gốc), nhưng happy path (tải model + tách nền thật) **vẫn chưa kiểm chứng
   được** vì trình duyệt trong sandbox không tới được staticimgly.com
   (`ERR_TUNNEL_CONNECTION_FAILED`; curl thì 200). Cần chạy lại
   `npx playwright test tests/e2e/background-removal.spec.js` trên mạng thật.
5. Ảnh tách nền là PNG (nặng hơn JPEG gốc đã nén) nhưng vẫn dưới giới hạn
   10MB của Cloudinary với ảnh đã resize ≤1200px; chưa có bước nén lại PNG.

## 14. Bổ sung 29/11/2026 — Kiểm tra end-to-end thật (Playwright)

Chi tiết đầy đủ: xem [`docs/BAO-CAO-E2E.md`](BAO-CAO-E2E.md).

- Hạ tầng E2E mới: `@playwright/test` 1.65.1 + `@axe-core/playwright`,
  `playwright.config.js` (desktop 1440px + mobile 375px, webServer `vite preview`),
  script `test:e2e`, 7 file test trong `tests/e2e/` (kèm `helpers.js` chèn session
  giả để qua `ProtectedRoute` khi chưa có Supabase thật), ảnh mẫu
  `tests/e2e/fixtures/havy_happy.png`, bằng chứng `tests/e2e/evidence/`.
- Kết quả: **40 test, 34 PASS, 6 FAIL** — chỉ là 3 vấn đề duy nhất × 2 viewport.
- 3 vấn đề tìm được:
  1. Trang Thông báo: unhandled rejection khi Supabase lỗi —
     `notificationService.js:18,29,47` `throw error` (object thô) +
     `NotificationsPage.jsx` `load()` không có `catch` → console
     `Error: [object Object]`. Bug thật, chỉ lộ khi backend lỗi.
  2. axe-core color-contrast [serious]: nút nền `#8B5CF6` chữ trắng 4.23:1
     (< 4.5:1) ở trang Tủ đồ — vi phạm quy tắc prompt mục 7.
  3. Tách nền happy path BLOCKED: trình duyệt sandbox không tới được
     `staticimgly.com` (`ERR_TUNNEL_CONNECTION_FAILED` sau ~0.3–0.6s;
     curl thì 200). Nhánh lỗi của app kiểm chứng OK (báo lỗi thân thiện sau
     313ms, giữ ảnh gốc, có nút thử lại). Model chưa từng được tải trong
     trình duyệt thật — cần chạy lại trên mạng thật.
- Lighthouse (preview local, trang `/`): Performance **81** (mục tiêu >85),
  Accessibility **100**, Best Practices **96** (mục tiêu 100), SEO **100**.
- `vercel dev` BLOCKED: `No existing credentials found. Please run vercel login`
  — chưa đăng nhập/link project, không tạo tài khoản.
- Cập nhật giới hạn mục 13.4: E2E đã chạy; tách nền happy path vẫn chưa kiểm
  chứng được (lý do mạng sandbox, xem trên), không còn là "chưa test" chung chung.
- `npm run lint` / `typecheck` / `npm test` (86 test) vẫn PASS sau khi thêm E2E.

---

## 15. Bổ sung 29/11/2026 — Đổi WeatherAPI → Open-Meteo, Weaviate → Upstash Vector (v3.1.0)

Theo yêu cầu của Tyler (đổi 2 dịch vụ, không đụng gì khác). Thư mục đổi tên
thành `lamastyler-vercel-supabase-upstash/`; ZIP cũ `...-weaviate.zip` đã xóa
sau khi ZIP mới verify OK.

### Đổi 1 — Thời tiết: WeatherAPI → Open-Meteo

- `api/_lib/weatherApi.ts` viết lại: nguồn chính Open-Meteo, **không key,
  không đăng ký**. Geocoding API đổi tên địa điểm → vĩ độ/kinh độ, rồi
  Forecast API lấy thời tiết hiện tại; mã WMO map sang nhãn tiếng Việt
  (`mapWmoCode`, có test riêng: 0 Trời quang, 61 Mưa, 95 Dông...).
- WeatherAPI chỉ còn là **fallback khi `WEATHERAPI_KEY` còn được set**; không
  có key thì lỗi gốc được throw để caller báo "không lấy được thời tiết".
  `WEATHERAPI_KEY` không còn là biến bắt buộc (đã bỏ cửa `not-configured`
  trong `api/getWeather.ts`).
- Ký ngữ cảnh thời tiết đổi secret: `WEATHER_CONTEXT_SECRET` (tùy chọn) →
  `WEATHERAPI_KEY` (nếu có) → `SUPABASE_SERVICE_ROLE_KEY` (luôn có ở
  production) — không cần thêm biến mới để thời tiết chạy.
- Ghi nguồn CC BY 4.0: `api/havySuggestOutfit.ts` ghi rõ nguồn trong prompt
  ("DỮ LIỆU THỜI TIẾT THỰC TẾ (Open-Meteo)") và trả `weather.source` về
  client; `HaVyCompanion.jsx` hiện dòng "🌤️ 25.5°C · Mây rải rác — Dữ liệu
  thời tiết: Open-Meteo" dưới tin nhắn có thời tiết.
- `src/pages/PrivacyPolicyPage.jsx`: WeatherAPI.com → Open-Meteo (không
  yêu cầu key/tài khoản).

### Đổi 2 — RAG: Weaviate → Upstash Vector

- `api/_lib/upstashVector.ts` mới (SDK chính thức `@upstash/vector` 1.2.6):
  env `UPSTASH_VECTOR_REST_URL` + `UPSTASH_VECTOR_REST_TOKEN` (integration
  Vercel của Upstash tự chèn), index 768 chiều (Gemini text-embedding-004),
  metadata filter kiểu SQL (`userId = '...' AND kind = '...'`), retry 1 lần
  cho lỗi mạng/5xx. `ensureIndex()` kiểm tra `dimension` qua `index.info()`
  và báo lỗi rõ nếu index chưa tạo hoặc sai số chiều (SDK không tự tạo index).
- `api/backfillUpstash.ts` mới (tối đa 20 item/lần, idempotent, lỗi từng món
  không dừng lô); `api/havySuggestOutfit.ts` dùng `searchSimilar` qua Upstash
  (`rag_method: 'upstash'`); `api/enhanceClothingAnalysis.ts` embed món mới
  rồi upsert (best-effort). **Fallback bắt buộc giữ nguyên**: Upstash lỗi /
  timeout / thiếu env → tủ đồ trực tiếp từ Supabase (tối đa 200 món).
- Code cũ chuyển vào `archive/weaviate/` kèm `README.md` giải thích lý do đổi
  (integration Vercel tự chèn env, serverless, không ngủ sau 7 ngày).
  Grep `weaviate` trong `api/` + `src/` = 0 (chỉ còn nhắc tới trong
  `archive/weaviate/` và ADR-03/ADR-08 lịch sử).
- `.env.local.example`: xóa `WEAVIATE_URL`/`WEAVIATE_API_KEY`, thêm 2 biến
  Upstash; `WEATHERAPI_KEY` ghi rõ chỉ còn là fallback tùy chọn.
- ADR mới `docs/adr/08-upstash-vector-rag.md` (số liệu free đã kiểm chứng:
  10.000 query/update/ngày, 1 GB dữ liệu, không cần thẻ, không tạm dừng);
  ADR-03 đánh dấu đã thay thế; ADR-01 + ADR-06 cập nhật theo.
- CSP `vercel.json`: `https://*.weaviate.cloud` → `https://*.upstash.io`.

### Kiểm chứng thật (29/11/2026)

| Gate | Kết quả |
|---|---|
| `npm run typecheck` | PASS, exit 0 (1 lỗi suy luận kiểu ở `searchSimilar` đã sửa bằng chú thích kiểu tường minh) |
| `npm run lint` | PASS, 0 errors, 0 warnings (chỉ còn warning Node `"type": "module"` có từ trước) |
| `npm test` | PASS — **96 unit (21 file) + 6 RLS integration = 102 test** (mới: 10 test Open-Meteo incl. map WMO + fallback WeatherAPI + ký/xác thực context; 13 test Upstash Vector mock SDK incl. filter, escape quote, kiểm tra dimension, fallback không gọi vector khi thiếu text) |
| `npm run build` | PASS, 13.12s — chunk chính vẫn 533KB (cảnh báo cũ, không tăng) |
| E2E smoke chạy lại | PASS — `navigation.spec.js` + `accessibility.spec.js`: **20/20** desktop + mobile (37.2s) |
| Test tách nền | Vẫn BLOCKED như trước (sandbox Chromium không ra Internet) — để nguyên |

### Giới hạn còn lại

1. **Chưa test live RAG Upstash + thời tiết Open-Meteo thật**: không có
   project Upstash/Supabase/Vercel thật. Cần: cài integration Upstash Vector
   từ Vercel Marketplace (tự chèn 2 biến `UPSTASH_VECTOR_REST_*`), tạo index
   **768 chiều** trong Upstash console, rồi gọi `backfillUpstash` và chat Hạ Vy
   để kiểm chứng.
2. Open-Meteo free giới hạn 10.000 calls/ngày (non-commercial), cần ghi nguồn
   (đã làm). Geocoding + forecast là 2 request cho 1 lần hỏi thời tiết.
3. Index Upstash phải tạo tay trước (SDK không tự tạo); nếu sai số chiều,
   `ensureIndex()` báo lỗi rõ chứ không tự sửa.

## 16. Bổ sung 29/11/2026 — Tạm ẩn luồng mua Premium trên deploy công khai (v3.1.1)

**Lý do:** SePay chưa cấu hình — `api/sepayWebhook.ts` bắt buộc có
`SEPAY_WEBHOOK_SECRET` hoặc `SEPAY_API_KEY`, thiếu cả hai thì mọi webhook
trả 401. QR vẫn hiện và tiền vẫn vào tài khoản, nhưng Premium không tự kích
hoạt. Để tránh bot/người dùng quét nhầm vào luồng mua chưa dùng được, UI
mua Premium bị ẩn trên bản deploy công khai.

**Cơ chế:** `src/lib/premiumVisibility.js` — `isPremiumPurchaseEnabled()`
hiện chỉ khi chạy ở `localhost` / `127.0.0.1` / `[::1]` (test nội bộ)
HOẶC `VITE_ENABLE_PREMIUM_PURCHASE === 'true'`. Mặc định (không set gì,
deploy Vercel): ẨN. Bật lại khi SePay đã sẵn sàng bằng cách set biến đó
trên Vercel + redeploy (đã ghi trong `.env.local.example`).

**Điểm đã ẩn (user chưa Premium):** thẻ "Nâng lên Premium" ở HomePage;
thẻ "Nâng cấp Premium" (gói + nút Mua + modal MBQR) ở SettingsPage;
nút "⭐ Nâng cấp Premium" trong QuotaResetBanner (OutfitsPage, khi hết
lượt) và trong MissionsPanel (qua CreditBadge). `handleBuyPremium` còn
chặn ở mức hàm để modal không mở được dù bị gọi trực tiếp.
**Không bị ẩn:** nhập mã quà tặng (GiftCodeInput) — đổi credit, không qua
SePay — được tách ra thành thẻ riêng, luôn hiển thị. Tài khoản đã Premium
vẫn thấy thẻ trạng thái "Bạn đang dùng Premium!" ở Settings.

| Gate | Kết quả |
|---|---|
| `npm run typecheck` | PASS, exit 0 |
| `npm run lint` | PASS, 0 errors, 0 warnings (chỉ còn warning Node `"type": "module"` có từ trước) |
| `npm run test:unit` | PASS — **103 test (22 file)**, mới: 7 test `premiumVisibility` (mặc định ẩn, env true/false, localhost, 127.0.0.1, domain Vercel, env thắng domain) |
| `npm run build` | PASS — chunk chính vẫn 533KB (cảnh báo cũ, không tăng) |
| E2E smoke chạy lại | PASS — `navigation.spec.js` + `accessibility.spec.js`: **20/20** desktop + mobile, gồm tab Cài đặt |

**Giới hạn còn lại:** đây là ẩn ở mức UI, không phải chặn ở mức server —
người biết code vẫn có thể gọi thẳng `createPendingTransaction`/`generateMBQR`
phía client, nhưng webhook không có key SePay thì Premium vẫn không tự
kích hoạt. Muốn bán Premium thật: đăng ký SePay, tạo webhook trỏ về
`/api/sepayWebhook`, điền `SEPAY_WEBHOOK_SECRET` (hoặc `SEPAY_API_KEY`) +
`SEPAY_EXPECTED_ACCOUNT`, rồi bật `VITE_ENABLE_PREMIUM_PURCHASE=true`.

## 17. Bổ sung 29/11/2026 — Sửa lỗi deploy Vercel: Node.js 20.x bị ngừng hỗ trợ (v3.1.1, không đổi số version)

**Lỗi gặp trên Vercel (deployment G3wahZsHk, Vercel Drop):** build chết sau 2s:
`Found invalid or discontinued Node.js Version: "20.x". Please set "engines": { "node": "26.x" } in your 'package.json' file to use Node.js 26.`
Nguyên nhân: `package.json` còn `"engines": {"node": "20.x"}` (giữ từ code
gốc), Vercel hiện không còn chấp nhận Node 20.

**Sửa:** chỉ đổi 1 dòng trong `package.json`: `"engines": {"node": "20.x"}`
→ `"engines": {"node": "26.x"}` — đúng như thông báo của Vercel yêu cầu.
Không còn chỗ nào khác tham chiếu Node 20 (`vercel.json` không set version
Node; `@types/node: ^20.0.0` chỉ là type definitions, không ảnh hưởng
runtime). Code không dùng API nào riêng của Node 20 nên chạy được trên 26.

| Gate | Kết quả |
|---|---|
| `npm run lint` | PASS, 0 errors |
| `npm run typecheck` | PASS, exit 0 |
| `npm run test:unit` | PASS — 103 test |
| `npm run build` | PASS (chạy trên Node 24 local; Vercel sẽ build bằng Node 26 theo engines) |

**Chưa kiểm chứng live:** lần deploy lại trên Vercel sau khi sửa — cần Tyler
deploy lại bằng ZIP mới và báo kết quả.

## 18. Bổ sung 30/11/2026 — Gộp 39 serverless function thành 1 router (v3.1.2)

**Lý do:** deploy GjGb6kYfw build xong trong 30s nhưng lỗi ở bước deploy:
`No more than 12 Serverless Functions can be added to a Deployment on the
Hobby plan. Create a team (Pro plan) to deploy more.` Vercel tính mỗi file
trực tiếp dưới `api/` là 1 function; project có 39 file `api/*.ts` nên vượt
giới hạn 12 của gói Hobby (không trả phí).

**Thay đổi:**
- 39 file `api/*.ts` chuyển vào `api/_handlers/` (thư mục gạch dưới nên
  Vercel không route). `api/_lib/` và mọi file trong đó giữ nguyên.
- `api/[route].ts` là file routable duy nhất dưới `api/` → **1 function**.
  Nó import tĩnh default export của cả 39 handler, map theo đúng tên
  endpoint cũ (`health`, `getWardrobe`, `generateOutfits-background`,
  `sepayWebhook`, `go`, …), đọc route từ `req.query.route` (array thì lấy
  phần tử đầu), route lạ/rỗng trả 404 JSON `{ error: 'Not found' }`, còn
  lại gọi đúng handler với req/res gốc, không đọc body, không sửa `req.url`
  hay `req.query`.
- Import trong các file đã chuyển: `./_lib/` → `../_lib/` (28 đường dẫn
  khác nhau, đã kiểm tra tất cả đều resolve). 2 import ngang hàng
  (`communityFeed` → `./communityPost`, `deleteImages` → `./deleteImage`)
  giữ nguyên vì cả hai file cùng chuyển sang `_handlers/`.
- `vercel.json` không đổi (pattern `functions.api/*.ts` vẫn khớp
  `api/[route].ts`, `maxDuration: 60` giữ nguyên), `src/` không đổi.
  Version bump 3.1.1 → 3.1.2 khi đóng gói lại ZIP.
- `tests/unit/exportUserDataCsv.test.js` cập nhật đường dẫn import
  `_internals` sang `api/_handlers/exportUserData.ts` (test duy nhất import
  trực tiếp 1 handler).

**Thêm endpoint mới:** tạo file trong `api/_handlers/` + thêm 1 import và
1 dòng vào map `routes` trong `api/[route].ts`. Không tạo thêm file trực
tiếp dưới `api/`.

**Kiểm tra `req.query`:** không handler nào đọc `req.query` trực tiếp —
tất cả qua `parseVercelRequest` (đọc query từ `req.url`), nên key `route`
Vercel thêm vào không lọt vào handler. `withAuth` đọc `req.url` để lấy tên
endpoint (chỉ để log) — `req.url` được truyền nguyên vẹn nên không đổi.

| Gate | Kết quả |
|---|---|
| `npm run typecheck` | PASS, exit 0 |
| `npm run lint` | PASS, 0 errors, 0 warnings (chỉ còn warning Node `"type": "module"` có từ trước) |
| `npm run test:unit` | PASS — **108 test (23 file)**, mới: 5 test `tests/unit/apiRouter.test.js` (route lạ → 404, route rỗng → 404, route array lấy phần tử đầu, `health` → 200/503 với field `status`, `getWardrobe` không auth → 401/405 error JSON, không crash, không success) |
| `npm run build` | PASS, 9.69s — chunk chính vẫn 533KB (cảnh báo cũ, không tăng) |

**Giới hạn / lưu ý còn lại:**
1. **sepayWebhook + body parser:** router KHÔNG export
   `config = { api: { bodyParser: false } }` vì 35 handler dùng `withAuth`
   đọc `req.body` đã parse sẵn — tắt body parser sẽ làm toàn bộ POST mất
   body. Do đó webhook SePay chạy qua nhánh fallback của `readRawBody`
   (`JSON.stringify(req.body)`), HMAC được verify trên JSON serialize lại
   thay vì đúng từng byte gốc. Thực tế SePay gửi JSON gọn (thứ tự key được
   giữ qua JSON.parse → JSON.stringify) nên vẫn khớp, nhưng nếu SePay đổi
   sang gửi JSON có khoảng trắng/xuống dòng thì HMAC sẽ fail và webhook
   trả 401. Nếu gặp trường hợp đó, cách sửa là tách riêng
   `api/sepayWebhook.ts` ra khỏi router (tổng 2 function, vẫn dưới giới
   hạn 12) — và vì SePay hiện chưa cấu hình (xem §16) nên rủi ro này chưa
   ảnh hưởng gì.
2. **Chưa kiểm chứng live:** deploy thật trên Vercel vẫn chờ Tyler redeploy
   và báo kết quả (kiểm tra `/api/health` trả 200/503 và đăng nhập/lưu tủ
   đồ hoạt động).

## 19. Bổ sung 30/11/2026 — Sửa lỗi CSP chặn Google Fonts (v3.1.3)

**Lỗi gặp trên deploy live (DevTools Issues/Console):** `Content Security
Policy blocks inline execution of scripts and stylesheets` — directive
`script-src-attr`, Blocked, tại `(index)`. Nguyên nhân: `index.html` tải
Google Fonts bằng mẹo `media="print" onload="this.media='all'"`. Thuộc tính
`onload="..."` là inline event handler, bị `script-src-attr` chặn (CSP trong
`vercel.json` đặt `script-src 'self' ...` không có `'unsafe-inline'` nên
`script-src-attr` fallback về đó cũng chặn). Hậu quả: stylesheet font mãi
ở `media="print"` nên Playfair Display + Inter không bao giờ áp dụng, app
rơi về font hệ thống. Lỗi này chỉ ảnh hưởng font chữ, KHÔNG gây ra trang
trắng (trang trắng là do thiếu `VITE_SUPABASE_*` env + Deployment
Protection đang bật — xem §17/§18 và hướng dẫn riêng).

**Sửa:** bỏ hẳn mẹo `preload as="style"` + `media="print"` + `onload` +
`<noscript>` trùng lặp trong `index.html`, thay bằng 1 thẻ `<link
rel="stylesheet">` thường trỏ thẳng Google Fonts (giữ 2 `preconnect`).
Không nới lỏng CSP (không thêm `'unsafe-inline'` vào `script-src`).
Grep toàn `src/` + `public/` + `index.html` không còn inline handler nào
khác (React gắn listener bằng `addEventListener` nên không vi phạm).

| Gate | Kết quả |
|---|---|
| `npm run build` | PASS — `dist/index.html` còn 0 `onload=`, 0 `preload`, link font thường đã có |
| `npm run lint` | PASS, 0 errors |
| `npm run typecheck` | PASS, exit 0 |
| `npm run test:unit` | PASS — 108 test |

**Chưa kiểm chứng live:** cần Tyler redeploy bằng ZIP v3.1.3 rồi mở DevTools
kiểm tra không còn lỗi `script-src-attr` và font Playfair/Inter đã áp dụng.

## 20. Bổ sung 30/11/2026 — Thêm SPA fallback rewrite, sửa 404 ở route con (v3.1.4)

**Lỗi gặp:** Lighthouse chạy trên `https://lamastyler.vercel.app/wardrobe`
báo trang trả HTTP 404, thiếu meta description, nút "VIEW DOCUMENTATION" /
"COPY DEBUG PROMPT" có accessible name lệch, CSP console errors, BFcache
không khôi phục được. Nguyên nhân gốc duy nhất: `vercel.json` KHÔNG có
`rewrites`. App là SPA (React Router) nên `/wardrobe` không phải file tĩnh;
mở trực tiếp / refresh / Lighthouse truy cập thẳng URL này thì Vercel trả
trang 404 của chính Vercel — Lighthouse đã chấm trang 404 đó chứ không phải
app: trang 404 không có meta description (còn `index.html` của app thì CÓ
sẵn `<meta name="description" content="Lama Stylers — AI Fashion
Assistant">`), các nút kia là nút của trang 404 Vercel, và CSP của app (áp
cho mọi response theo `source: /(.*)`) chặn inline script của trang 404 nên
sinh console errors. Điều hướng trong app (bấm tab Tủ đồ) vẫn chạy vì React
Router xử lý ở client.

**Sửa:** thêm vào `vercel.json`:
`"rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]`.
Vercel ưu tiên file tĩnh và serverless function trước rewrite nên `/api/*`
(router `api/[route].ts`) và `/assets/*` không bị ảnh hưởng. JSON đã kiểm
chứng parse OK.

**Không phải lỗi của app (không sửa):** ~280 KiB "JavaScript không sử dụng"
Lighthouse chỉ ra là code của extension trình duyệt (Merlin, Blog
Summarizer...) trên máy chạy audit, không phải JS của app — muốn số đo sạch
thì chạy Lighthouse ở chế độ ẩn danh / tắt extension. FID tối đa 160 ms là
ước lượng lab, trong ngưỡng chấp nhận được.

| Gate | Kết quả |
|---|---|
| `vercel.json` JSON parse | PASS |
| `npm run build` | PASS |
| `npm run lint` | PASS, 0 errors |
| `npm run typecheck` | PASS, exit 0 |
| `npm run test:unit` | PASS — 108 test |

**Chưa kiểm chứng live:** cần Tyler redeploy bằng ZIP v3.1.4 rồi mở thẳng
`https://lamastyler.vercel.app/wardrobe` (phải ra trang Tủ đồ, không còn
404) và chạy lại Lighthouse — nên chạy ở cửa sổ ẩn danh để loại extension.

## 21. Bổ sung 30/11/2026 — Sửa crash toàn bộ API: ESM vs CommonJS (v3.1.5)

**Lỗi gặp trên deploy live:** mọi API đều 500 `FUNCTION_INVOCATION_FAILED`
(không lưu được gì, không dùng được chức năng nào, không nhận credit).
Vercel log cho 2 request mẫu (`POST /api/havySuggestOutfit`,
`POST /api/missions`) đều giống nhau:

```
Warning: Failed to load the ES module: /var/task/api/[route].js.
  Make sure to set "type": "module" in the nearest package.json
  file or use the .mjs extension.
SyntaxError: Cannot use import statement outside a module
  /var/task/api/[route].js:22
  import affiliateClick from './_handlers/affiliateClick';
Node.js process exited with exit status: 1.
```

**Nguyên nhân gốc:** `tsconfig.json` đặt `"module": "ESNext"` nên Vercel
transpile `api/*.ts` giữ nguyên câu lệnh `import`, nhưng `package.json`
không có `"type": "module"` nên Node load file `.js` biên dịch ra dưới
dạng CommonJS → `import` là SyntaxError ngay lúc nạp module, trước cả khi
handler chạy. Vì toàn bộ 39 endpoint đi qua 1 function duy nhất
(`api/[route].ts`, §18) nên 1 lỗi nạp module giết chết toàn bộ API. Lỗi này
tồn tại từ v3.0.0 (code API dùng ESM từ đầu, chạy được trên Netlify nhờ
esbuild bundle riêng) nhưng chưa từng lộ ra vì chưa có deploy live nào gọi
API thật; các gate local (tsc, lint, vitest, vite build) đều không nạp code
API bằng Node CJS nên không bắt được.

**Sửa (2 phần, thiếu 1 phần vẫn crash):**
1. Thêm `"type": "module"` vào `package.json` — Node load file `.js` dưới
   dạng ESM. Đã kiểm tra: 4 file config `.js` (vite, vitest, eslint,
   playwright) đều đã dùng cú pháp ESM nên không bị ảnh hưởng.
2. Thêm đuôi `.js` cho toàn bộ import tương đối trong `api/` (49 file,
   178 import, ví dụ `'./_handlers/affiliateClick'` →
   `'./_handlers/affiliateClick.js'`) — Node ESM bắt buộc có đuôi file
   trong import tương đối (không tự đoán `.js` như CommonJS `require`).
   TypeScript (`moduleResolution: bundler`) và vitest đều hiểu `./x.js`
   trỏ tới `./x.ts` nên không đổi logic. Không có dynamic import,
   import thư mục hay import `.ts` trong `api/`. `src/` (frontend, Vite
   tự resolve) giữ nguyên.

| Gate | Kết quả |
|---|---|
| `npm run typecheck` | PASS, exit 0 |
| `npm run lint` | PASS, 0 errors |
| `npm run test:unit` | PASS — 108 test (23 files) |
| `npm run build` | PASS |
| Mô phỏng runtime Vercel (mới) | `tsc` biên dịch `api/` ra `/tmp` với `package.json` `{"type":"module"}` + symlink `node_modules`, chạy Node gọi router thật: `GET health` trả **503 JSON đúng thiết kế** (`status: degraded`, liệt kê env thiếu) thay vì SyntaxError; `GET getWardrobe` trả **405 JSON** (chỉ nhận POST) — chứng minh router nạp được và dispatch chạy |

**Chưa kiểm chứng live:** cần Tyler redeploy bằng ZIP v3.1.5 rồi mở
`https://lamastyler.vercel.app/api/health` — phải trả JSON (200 `ok` khi
đủ env, hoặc 503 `degraded` kèm danh sách env thiếu — đều là phản hồi
bình thường, KHÔNG còn 500). Sau đó vẫn cần: điền đủ env theo danh sách
`missing` trong JSON đó, và chạy 4 file SQL trong Supabase (tới lúc đó
`checks.supabase` mới `ok`, vì bảng `profiles` chưa tồn tại thì query
health vẫn báo `Supabase query failed`).

## 22. Bổ sung 30/11/2026 — Sửa rewrite catch-all nuốt mất /api/* (v3.1.6)

**Lỗi gặp trên deploy live:** sau khi deploy bản có rewrite SPA (§20),
`/api/health` không còn 500 nữa mà trả về **HTTP 200 với body là
`index.html`** (curl kiểm chứng: `Content-Type: text/html`,
`Content-Disposition: inline; filename="index.html"`, `X-Vercel-Cache:
HIT`), trình duyệt mở `/api/health` bị đưa về trang đăng nhập của SPA.
Toàn bộ API vẫn chết — nhưng theo cách khác: request không tới được
function nữa. Ngoài ra asset hash live (`index-Ci8o_sud.js`) khác với bản
build v3.1.5 (`index-DG8mmz5W.js`) nên deployment đang chạy chưa phải
v3.1.5.

**Nguyên nhân gốc:** rewrite ở §20 chỉ có 1 rule catch-all
`/(.*) → /index.html`. Vercel đánh giá các rule rewrite theo thứ tự,
rule nào khớp trước thắng — catch-all khớp cả `/api/*` nên nó chặn request
API trước khi tới function (đây là "catch-all trap" đã biết; mẫu đúng phải
có rule giữ API đứng trước). Sửa:

```json
"rewrites": [
  { "source": "/api/:path*", "destination": "/api/:path*" },
  { "source": "/((?!api/).*)", "destination": "/index.html" }
]
```

Rule 1 giữ nguyên mọi request `/api/*` cho function; rule 2 (negative
lookahead `(?!api/)`) chỉ fallback các path còn lại về SPA. ZIP v3.1.6
gồm cả sửa này và sửa ESM §21 nên 1 lần redeploy sửa cả 2 lỗi.

| Gate | Kết quả |
|---|---|
| `vercel.json` JSON parse | PASS |
| `npm run build` | PASS |
| `npm run lint` | PASS, 0 errors |
| `npm run typecheck` | PASS, exit 0 |
| `npm run test:unit` | PASS — 108 test |

**Chưa kiểm chứng live:** cần Tyler redeploy bằng ZIP v3.1.6 rồi kiểm tra
bằng curl/trình duyệt: `https://lamastyler.vercel.app/api/health` phải
trả JSON (`Content-Type: application/json`, 200 `ok` hoặc 503 `degraded`
kèm danh sách env thiếu — đều bình thường), và `/wardrobe` mở thẳng vẫn
ra trang Tủ đồ. Nếu trình duyệt vẫn thấy trang cũ thì hard-refresh
(Ctrl+Shift+R) vì edge cache có thể còn giữ `index.html` cũ cho
`/api/health`.
