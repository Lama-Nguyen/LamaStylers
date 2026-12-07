# BÁO CÁO KIỂM CHỨNG END-TO-END — Lama Stylers v3.0.0

Ngày chạy: **29/11/2026**. Chạy thật trên Chromium 159.0.8154.6 (Playwright 1.65.1),
2 viewport: desktop 1440×900 và mobile 375×667 (Chromium, iPhone UA).
Server: `vite preview` sau `npm run build` (xem "Môi trường test" bên dưới).
Báo cáo này không bịa kết quả: luồng nào chưa chạy được thì ghi BLOCKED kèm lý do.

## 1. Tổng kết

| Hạng mục | Kết quả |
|---|---|
| Tổng số test E2E | **40** (20 test × 2 viewport) |
| PASS | **34** |
| FAIL | **6** — nhưng chỉ là **3 vấn đề duy nhất, lặp lại ở cả 2 viewport** |
| Test unit + integration (`npm test`) | PASS — 80 unit + 6 RLS = **86 test** (không đổi) |
| `npm run typecheck` | PASS, exit 0 |
| `npm run lint` | PASS, 0 errors, 0 warnings (sau khi sửa 3 lỗi `window is not defined` ở `tests/e2e/helpers.js` bằng `globalThis`) |
| `npm run build` | PASS, ~10s |

### 3 vấn đề tìm được (chi tiết ở mục 3)

| # | Vấn đề | Mức độ | Trạng thái |
|---|---|---|---|
| 1 | Trang **Thông báo**: unhandled promise rejection khi Supabase lỗi — `notificationService.js` `throw error` (object thô) + `NotificationsPage.jsx` `load()` không có `catch` → console `Error: [object Object]` | Bug thật (chỉ lộ khi backend lỗi) | FAIL ở cả 2 viewport |
| 2 | **axe-core color-contrast [serious]**: nút nền `#8B5CF6` chữ trắng chỉ đạt 4.23:1 (< 4.5:1) ở trang Tủ đồ — vi phạm đúng quy tắc prompt mục 7 | Bug thật (WCAG AA) | FAIL ở cả 2 viewport |
| 3 | **Tách nền happy path BLOCKED**: trình duyệt trong sandbox không tới được `staticimgly.com` (`ERR_TUNNEL_CONNECTION_FAILED`) — model chưa từng được tải trong trình duyệt thật | BLOCKED (mạng sandbox) | FAIL ở cả 2 viewport (fail có chủ đích, kèm bằng chứng) |

## 2. Bảng từng luồng

| Luồng | Desktop | Mobile | Ghi chú |
|---|---|---|---|
| Load `/` → AuthPage (tiêu đề, form, Google) | PASS | PASS | Không uncaught error. Ảnh `01-auth-page.png` |
| `/home` chưa login → redirect về `/` | PASS | PASS | |
| `/privacy-policy` công khai | PASS | PASS | |
| BottomNav đủ 6 tab | PASS | PASS | Trang chủ, Tủ đồ, Phối đồ, Cộng đồng, Thông báo, Cài đặt |
| Tab Trang chủ → `/home` | PASS | PASS | |
| Tab Tủ đồ → `/wardrobe` | PASS | PASS | Hiện trạng thái lỗi thân thiện "Không thể tải tủ đồ. Vui lòng thử lại." vì không có backend (đúng kỳ vọng) |
| Tab Phối đồ → `/outfits` | PASS | PASS | |
| Tab Cộng đồng → `/community` | PASS | PASS | Render không crash, `10-community.png` |
| Tab Thông báo → `/notifications` | **FAIL** | **FAIL** | Vấn đề #1 (unhandled rejection) |
| Tab Cài đặt → `/settings` | PASS | PASS | |
| Mở modal thêm đồ, upload ảnh mẫu | PASS | PASS | Nút "Tách nền (miễn phí)" hiện sau khi upload, `05-add-modal-analyze.png` |
| Đăng nhập sai → lỗi thân thiện, không crash | PASS | PASS | `08-login-failed.png`. (Đã sửa 1 lỗi selector trong test: ban đầu bấm nhầm tab "Đăng nhập" thay vì nút submit `.btn-primary`.) |
| GiftCode sai → lỗi thân thiện, không crash | PASS | PASS | `09-giftcode-wrong.png`. GiftCode nằm trong mục "Nâng cấp Premium" (đóng mặc định) — test phải mở mục này trước. Lỗi đến từ `/api/redeemGiftCode` không có ở preview (proxy ECONNREFUSED tới localhost:8888). |
| Mở chat Hạ Vy, gửi tin nhắn | PASS | PASS | Tin "Áo thun trắng phối với gì?" đã gửi; Hạ Vy hiện "đang nghĩ..." rồi kẹt (không có API thật) — không crash. `12-havy-sent.png`. (Đã sửa 1 lỗi selector trong test: ô nhập là `<textarea placeholder="Hỏi Hạ Vy về thời trang...">`, test cũ tìm `input[placeholder*="hỏi"]` nên bỏ qua bước gửi.) |
| Modal Feedback mở từ nút nổi | PASS | PASS | `13-feedback-modal.png` |
| axe-core AuthPage (critical/serious) | PASS | PASS | 0 lỗi critical/serious |
| axe-core Home (critical/serious) | PASS | PASS | 0 lỗi critical/serious |
| axe-core Wardrobe (critical/serious) | **FAIL** | **FAIL** | Vấn đề #2 (color-contrast) |
| Tách nền trên trình duyệt thật | **FAIL (BLOCKED)** | **FAIL (BLOCKED)** | Vấn đề #3 — xem mục 3.3 |

Bằng chứng: `tests/e2e/evidence/` (19 file: screenshot từng luồng +
`bg-removal-timings.json` + `lighthouse.json`).

## 3. Chi tiết 3 vấn đề

### 3.1 Trang Thông báo: unhandled rejection — bug thật

**Dấu hiệu:** mở `/notifications` (đã login giả, Supabase dummy không tới được),
trang vẫn hiện trạng thái trống "Chưa có thông báo nào", nhưng console có
`Error: [object Object]` và Playwright ghi nhận 1 uncaught page error
(message `"Object"`, stack rỗng).

**Chuỗi nguyên nhân (đã xác minh bằng code + log mạng):**
1. `src/pages/NotificationsPage.jsx` — `load()` chỉ có `try { ... } finally { setLoading(false) }`,
   **không có `catch`**; `useEffect(() => { load() }, [load])` cũng không bắt lỗi.
2. `src/services/notificationService.js:18, 29, 47` — `if (error) throw error`:
   ném thẳng object lỗi thô của Supabase (không phải `Error`).
3. Khi Supabase không tới được, supabase-js trả về error object → `throw error`
   → promise `load()` reject mà không ai bắt → unhandled rejection.
4. Handler toàn cục trong `src/main.jsx`:
   `window.addEventListener("unhandledrejection", e => console.error(e.reason instanceof Error ? e.reason : new Error(String(e.reason))))`
   — `String(object)` = `"[object Object]"` nên console chỉ còn `Error: [object Object]`,
   mất hết nội dung lỗi thật.

**Gợi ý sửa (chưa làm — task này chỉ kiểm tra, không sửa code app):**
`notificationService.js`: `throw new Error(error.message || 'Không tải được thông báo')`
thay cho `throw error` (3 chỗ); và/hoặc thêm `catch` trong `NotificationsPage.load()`
để hiện lỗi thân thiện thay vì rejection không ai bắt.
Lưu ý: bug chỉ lộ khi backend lỗi/không tới được; với Supabase thật đang chạy tốt
thì không thấy — nhưng đây đúng là trường hợp cần xử lý (mất mạng).

### 3.2 axe-core: color-contrast [serious] ở trang Tủ đồ — bug thật

2 node vi phạm, cùng 1 nguyên nhân — chữ trắng trên nền `#8B5CF6`,
tỉ lệ tương phản **4.23:1**, yêu cầu WCAG AA là **4.5:1**:

| Node | Nội dung |
|---|---|
| `#main-content > div > div:nth-child(2) > button:nth-child(1)` | Chip lọc "Tất cả" (đang active) |
| `div > div:nth-child(1) > div > button:nth-child(1)` | 1 nút filter/chip khác cùng style |

Đây là vi phạm đúng quy tắc prompt mục 7 đã ghi sẵn:
"Không dùng `#8B5CF6` làm nền chữ trắng" — nút chính phải là `#7C3AED` (5.7:1).
**Gợi ý sửa:** đổi nền chip/nút active sang `#7C3AED` (hoặc đậm hơn) để đạt ≥ 4.5:1.

Thêm 1 lỗi **moderate** (không tính fail): `region` — nút nổi Hạ Vy
(`div[title="Chat với Hạ Vy"]`) nằm ngoài landmark. AuthPage và Home:
0 lỗi critical/serious.

### 3.3 Tách nền trên trình duyệt thật — BLOCKED vì mạng sandbox

**Kết quả:** FAIL có chủ đích (không báo pass). Nhánh lỗi của app kiểm chứng OK;
happy path (tách nền thật) **chưa kiểm chứng được**.

**Bằng chứng đo được** (`tests/e2e/evidence/bg-removal-timings.json`):
- Bấm "Tách nền (miễn phí)" → sau **313ms** hiện lỗi thân thiện:
  "Không tải được model tách nền (lỗi mạng). Ảnh gốc vẫn được giữ nguyên,
  bạn cứ thêm đồ bình thường nhé." + nút "Thử tách nền lại" + ảnh gốc vẫn còn.
- Request duy nhất tới `staticimgly.com`:
  `https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/resources.json`
  chết với **`net::ERR_TUNNEL_CONNECTION_FAILED`**.
- Không có uncaught page error trong luồng này.

**Vì sao kết luận là lỗi mạng sandbox, không phải lỗi app:**
- `curl` từ shell tới cùng URL trả **HTTP 200** (cả `resources.json` lẫn 1 chunk
  model, `Content-Length: 4194304`); model `isnet_quint8` tồn tại, 11 chunk, ~44MB.
- Nhưng **mọi** request từ Chromium trong sandbox tới host ngoài đều chết cùng lỗi
  (`fonts.googleapis.com`, `dummy.supabase.co` cũng vậy) — kể cả khi cấu hình
  proxy rõ ràng cho Chromium (`proxy.server` + `bypass: localhost`).
  Proxy cho phép curl nhưng từ chối CONNECT tunnel từ Chromium.
- Kết luận: trình duyệt trong sandbox này không ra được Internet ngoài;
  trên máy dev / mạng thật của user, model có thể tải bình thường —
  **nhưng điều đó chưa được kiểm chứng ở đâu cả**.

**Để mở khóa:** chạy lại test này trên máy dev hoặc mạng không qua proxy chặn:
`npx playwright test tests/e2e/background-removal.spec.js --project=desktop`
— nếu pass sẽ ghi `bg-removal-timings.json` với mốc `done-badge-visible`
và thời gian tải model + suy luận thật.

## 4. Lighthouse (chạy trên preview local, trang `/` chưa login)

| Chỉ số | Kết quả | Mục tiêu (prompt mục 6) |
|---|---|---|
| Performance | **81** | > 85 — **chưa đạt** |
| Accessibility | **100** | 100 — đạt |
| Best Practices | **96** | 100 — **chưa đạt** |
| SEO | **100** | > 90 — đạt |

Chi tiết: FCP 0.7s, LCP 0.7s, TTI 3.0s, **TBT 790ms**, Speed Index 1.7s, CLS 0.
Performance hụt do main-thread work 2.1s (TBT 790ms).
Best Practices hụt do 2 audit score 0: `errors-in-console` (console errors từ
request lỗi tới Supabase dummy + Google Fonts bị chặn) và `valid-source-maps`
(thiếu source maps cho JS lớn — build đang `sourcemap: false`).
File: `tests/e2e/evidence/lighthouse.json`.
Lưu ý: lần chạy Lighthouse đầu tiên lỗi `NO_FCP` (trang không paint);
chạy lại với `--proxy-bypass-list=localhost,127.0.0.1` thì chạy được.

## 5. `vercel dev` — BLOCKED (đúng như dự kiến, không tạo tài khoản)

```
$ npx vercel dev --yes
Vercel CLI 68.0.0
Error: No existing credentials found. Please run `vercel login` or pass "--token"
```

- Chưa có thư mục `.vercel` (project chưa link), chưa đăng nhập Vercel.
- **Không** đăng nhập / tạo tài khoản theo yêu cầu task; dừng đúng ở bước này.
- Env server mà API cần (quét từ `api/`, chỉ nêu tên — không có giá trị thật):
  `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`,
  `GEMINI_API_KEY`, `GEMINI_PRO_API_KEY`, `OPENROUTER_API_KEY`, `XTROUTER_API_KEY`,
  `WEAVIATE_URL`, `WEAVIATE_API_KEY` → (v3.1.0: đã thay bằng `UPSTASH_VECTOR_REST_URL`,
  `UPSTASH_VECTOR_REST_TOKEN`), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
  `CLOUDINARY_API_SECRET`, `WEATHERAPI_KEY` (v3.1.0: chỉ còn là fallback tùy chọn;
  nguồn chính Open-Meteo không cần key), `AFFILIATE_SHOPEE_TEMPLATE`,
  `AFFILIATE_LAZADA_TEMPLATE`, `SEPAY_WEBHOOK_SECRET`, `SEPAY_API_KEY`,
  `SEPAY_EXPECTED_ACCOUNT`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`,
  `GIFT_CODES_JSON`, `GIFT_CODES_ALLOW_DEV`, `CLEANUP_SECRET`, `ALLOWED_ORIGINS`.

## 6. Các luồng BLOCKED vì thiếu backend thật (chưa chạy được end-to-end thật)

| Luồng | Cần gì để mở khóa |
|---|---|
| Đăng nhập / đăng ký / Google login thật | Project Supabase + `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` thật |
| Lưu / tải tủ đồ, upload ảnh Cloudinary | Supabase (SQL 01→02→03) + `CLOUDINARY_*` |
| Phân tích ảnh AI, tạo outfit AI | `GEMINI_API_KEY` (hoặc OpenRouter/XTRouter) |
| Chat Hạ Vy trả lời thật | `GEMINI_API_KEY` + tủ đồ thật trong Supabase |
| RAG Upstash Vector (tìm ngữ nghĩa) | Upstash Vector free + `UPSTASH_VECTOR_REST_URL`, `UPSTASH_VECTOR_REST_TOKEN` (integration Vercel tự chèn) + tạo index 768 chiều + chạy `api/backfillUpstash` |
| API cộng đồng (đăng bài, thích, lưu) | Supabase (SQL 05_community) + Vercel API |
| GiftCode thật, SePay webhook | `GIFT_CODES_JSON`, `SEPAY_*` + Vercel deploy |
| Tách nền happy path | Mạng thật (xem 3.3) |
| k6 load test 500 user | Project Vercel đã deploy + dữ liệu thật — **chưa chạy** |

## 7. Môi trường test (để chạy lại)

- Build E2E dùng env GIẢ (app throw nếu thiếu — xem phát hiện phụ):
  `VITE_SUPABASE_URL=https://dummy.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-anon-key npm run build`
- `tests/e2e/helpers.js` chèn session giả vào localStorage trước khi app load
  (key `sb-dummy-auth-token`, JWT tự ký hết hạn năm 2100; supabase-js không
  verify chữ ký phía client nên qua được `ProtectedRoute`). Đây là stub
  **chỉ dùng cho test** — mọi request về `dummy.supabase.co` và `/api` đều
  thất bại như kỳ vọng.
- Chromium: `npx playwright install chromium` **thất bại 2 lần** trong sandbox
  (download failure, code=1, sau ~8 phút); đã tải zip Chrome for Testing
  159.0.8154.6 bằng `curl` (199MB + headless shell 125MB) rồi giải nén tay vào
  `~/.cache/ms-playwright/chromium-1255/chrome-linux64/` và
  `chromium_headless_shell-1255/chrome-headless-shell-linux64/`.
  `playwright install-deps` cần sudo nên **không chạy** — may là `ldd` cho thấy
  Chrome không thiếu thư viện hệ thống nào.
- Config mobile ban đầu dùng `devices['iPhone 13']` (mặc định WebKit, chưa cài)
  → 20/20 test mobile fail vì không có browser; đã sửa thành Chromium +
  viewport 375×667 + iPhone UA trong `playwright.config.js`.

## 8. Phát hiện phụ (ngoài bảng test)

1. **App trắng trang nếu thiếu env**: `src/services/supabase.js` throw ở top-level
   khi thiếu `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`; lỗi xảy ra lúc import
   module nên `ErrorBoundary` không bắt được — trang trắng hoàn toàn, không có
   thông báo thân thiện nào. Nên hiện màn hình "thiếu cấu hình" thay vì throw.
2. **Google Fonts bị chặn trong sandbox** (`fonts.googleapis.com` →
   `ERR_TUNNEL_CONNECTION_FAILED`); app vẫn hiển thị bằng font fallback, không crash.
3. **`/api/*` ở `vite preview` trả 500**: preview proxy `/api` tới `localhost:8888`
   (vite.config.js) nhưng không có gì chạy ở đó → `ECONNREFUSED`; UI xử lý bằng
   lỗi thân thiện (đã kiểm chứng ở GiftCode + login).
4. `tests/e2e/report/` (HTML report) và `test-results/` (trace/screenshot lỗi) được
   tạo khi chạy test nhưng **không** đưa vào ZIP.

## 9. Cách chạy lại

```bash
npx playwright install chromium   # lần đầu (sandbox có thể phải tải tay như mục 7)
VITE_SUPABASE_URL=https://dummy.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-anon-key npm run build
npm run test:e2e                   # toàn bộ (desktop + mobile)
npx playwright test tests/e2e/background-removal.spec.js --project=desktop  # chỉ tách nền
```

## 10. Sửa 2 lỗi E2E (29/11/2026, sau lần chạy đầu)

### 10.1 Lỗi 1 — Trang Thông báo: unhandled promise rejection → ĐÃ SỬA
- `src/services/notificationService.js`: 3 chỗ `throw error` → `throw new Error(error.message || '...')`
  (tạo: "Không thể tạo thông báo. Vui lòng thử lại."; tải: "Không thể tải thông báo. Vui lòng thử lại.";
  đếm chưa đọc: "Không thể đếm thông báo chưa đọc. Vui lòng thử lại."). Message gốc của Supabase
  vẫn giữ trong `Error` để debug.
- `src/pages/NotificationsPage.jsx`: `load()` thêm `catch` (ghi `console.error` + `setLoadError`),
  render thêm trạng thái lỗi thân thiện (icon 📶, tiêu đề "Không tải được thông báo", message lỗi,
  nút "↻ Thử lại" gọi lại `load()`), dùng token `--btn-primary` cho nút thử lại.
- Không lan ra service khác: chỉ sửa trong phạm vi notification.

### 10.2 Lỗi 2 — Tương phản màu + landmark → ĐÃ SỬA
- Token mới `src/styles/global.css`: `--btn-primary: #7C3AED` (chữ trắng đạt 5.7:1, WCAG AA).
- Chip lọc active + nút "Thêm đồ" + nút tách nền ở `src/pages/WardrobePage.jsx` (3 chỗ gây lỗi axe):
  nền `#8B5CF6` → `var(--btn-primary)`.
- Quét 1 lượt toàn app, đổi mọi chỗ chữ trắng trên nền `#8B5CF6` sang token (tổng 19 vị trí):
  `ErrorBoundary`, `FeedbackButton` (2), `MBQRPayment` (vòng bước + nút thử lại), `GiftCodeInput`,
  `AddClothingModal` (nút phân tích nhanh + nút tách nền), `LiveCamera`, `HaVyCompanion` (nút gửi),
  `PWAInstallPrompt`, `StyleAnalysisPage` (2), `OutfitEditor`, `AdManager` (nút nhận credit),
  `SettingsPage` (badge "TỐT NHẤT", avatar, nút gói). Còn sót `#8B5CF6` chỉ ở dạng trang trí
  không có chữ (chấm dot, thanh tiến trình, viền, màu chữ/icon trên nền tối, gradient-text) — không vi phạm.
- Landmark: `src/App.jsx` bọc 3 widget nổi ngoài `<main>` bằng `<aside>` có nhãn riêng
  (`"Trợ lý Hạ Vy"`, `"Góp ý"`, `"Credit và nhiệm vụ"`) — axe `region` hết báo. Không dời
  `HaVyCompanion` vào trong `<main>` vì `.page-enter` có animation `transform`, sẽ làm lệch
  vị trí `position: fixed` của bong bóng trong lúc chuyển trang.

### 10.3 Chạy lại 2 spec bị fail (29/11/2026)
- Lệnh: `VITE_SUPABASE_URL=https://dummy.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-anon-key npm run build`
  rồi `npx playwright test tests/e2e/navigation.spec.js tests/e2e/accessibility.spec.js`
- **Kết quả: 20/20 PASS (37.3s)** — desktop 1440px + mobile 375px: tab "Thông báo" không còn
  pageerror; axe-core trang Tủ đồ 0 lỗi critical/serious (kể cả `region`); các tab còn lại vẫn PASS.
  (Lưu ý: lần chạy lại đầu tiên fail do build thiếu env giả → dist trắng trang; đã build lại với
  env giả theo `tests/e2e/README.md` rồi chạy lại — xem mục 9.)
- Test tách nền vẫn BLOCKED như trước (sandbox Chromium không ra Internet) — không động vào.
- Kiểm chứng khác sau khi sửa: `npm run lint` PASS (0 errors, 0 warnings),
  `npm run typecheck` PASS, `npm test` PASS (80 unit + 6 RLS integration = 86),
  `npm run build` PASS (11.11s; cảnh báo chunk 533KB có từ trước, không tăng).
