# Nâng cấp Lama Stylers — Vercel + Supabase, mọi luồng lên 10/10

Ngày: 29/11/2026. Làm **tại chỗ** trên bản Supabase đã fix trước đó
(Atelier style, đã gỡ Resend, đã fix thumbnail `mapOutfit` + CSP) — không
làm lại từ đầu. Mọi thay đổi dưới đây đều giữ nguyên tắc: **free hoàn toàn,
không cần thẻ, thoải mái cho 100 user**; không thêm secret vào code;
key Gemini BYOK của user vẫn chỉ ở localStorage, không đồng bộ lên server.

> Chưa kiểm chứng live: vẫn chưa có project Supabase/Vercel thật nên
> **đăng nhập/lưu đồ end-to-end chưa được xác minh ngoài đời thực**.
> Xem mục 9.

---

## 1. Chuyển sang layout Vercel (giữ logic Netlify nguyên vẹn)

Quyết định: handler đã viết theo kiểu Vercel (`req, res`) rồi bọc bằng
`toNetlifyHandler` trong `netlify/functions/lib/netlifyAdapter.js`, nên
**không viết lại 32 function** — thêm `api/` wrapper tái dùng đúng lib code
cũ, và ghi rõ phần nào vẫn mang hơi hướng Netlify (mục 10).

| Thay đổi | File |
|---|---|
| `vercel.json` mới: `buildCommand: npm run build`, `framework: vite`, `functions.api/*.js.maxDuration = 60`, headers copy từ `netlify.toml` + thêm `https://*.vercel.app` vào `connect-src` (CSP đã fix trước đó được giữ nguyên) | `vercel.json` (1 dòng JSON) |
| Bridge Vercel → Netlify-style event (đọc raw body stream cho webhook SePay) | `api/_lib/vercelBridge.js` |
| Wrapper cho **33** function (32 cũ + `backfillEmbeddings` mới); `api/sepayWebhook.js` có `config.api.bodyParser = false` để giữ raw body cho HMAC | `api/*.js` (33 file) |
| `netlify.toml` giữ nguyên, thêm ghi chú đầu file rằng Vercel là primary | `netlify.toml` |
| `.env.local.example` viết lại cho Vercel + Supabase: chỉ tên biến + placeholder, không secret | `.env.local.example` |
| `callApi` thêm hỗ trợ `VITE_API_BASE` (fallback `VITE_NETLIFY_API_BASE`, rồi `/api`) | `src/services/callApi.js:10` |

Kiểm chứng bridge: `/tmp/test_bridge.cjs` — `api/go.js` → 302 redirect,
`api/health.js` → 503 degraded (đúng kỳ vọng khi chưa set env).

> **Lưu ý quan trọng:** `maxDuration: 60` chỉ có hiệu lực trên Vercel
> **Pro / Fluid**. Gói **Hobby giới hạn 10s** cho Serverless Function —
> đừng kỳ vọng Hobby cho 60s. Các số timeout ở mục 2 được chọn để vừa
> trong 60s, nhưng trên Hobby thì function vẫn bị cắt ở 10s (xem mục 10).

---

## 2. Nới timeout — bảng số mới (cũ → mới)

| Chỗ | Cũ | Mới | File:dòng |
|---|---|---|---|
| Client `callApi` mặc định | 15s | **60s** | `src/services/callApi.js:35` |
| Server guard `TIMEOUT_MS` | 8.5s | **50s** | `netlify/functions/lib/withTimeout.js:3` |
| Vision mỗi lần thử | 7.7s | **20s** | `netlify/functions/lib/geminiService.js:73` (`CLOTHING_VISION_TIMEOUT_MS`) |
| Ngân sách cả giai đoạn vision | — (không có) | **45s** (`VISION_STAGE_BUDGET_MS`) | `netlify/functions/lib/geminiService.js:74` |
| Timeout mỗi model | 4s | **15s** | `netlify/functions/lib/geminiService.js:65` (`PER_MODEL_TIMEOUT_MS`) |
| Timeout mỗi lần gọi `aiProviderChain` | 4s | **12s** | `netlify/functions/lib/aiProviderChain.js:274` (`PER_CALL_TIMEOUT_MS`) |
| Retry strict-prompt trong `analyzeClothing` | gần như không bao giờ kịp | **15s riêng** trong ngân sách 45s | `netlify/functions/analyzeClothing.js` |
| Guard riêng `analyzeClothing`, `editOutfit`, `enhanceClothingAnalysis`, `generateStyleInsight`, `havySuggestOutfit` | 8.5s | **50s** | các file function tương ứng |
| `exportUserData` | 9s | **45s** | `netlify/functions/exportUserData.js` |
| Client `generateOutfits` / `getOutfitGenerationJob` | 15s | **60s / 30s** | `src/services/outfitService.js:45,71` |
| Client `editOutfit` | 9s | **30s** | `src/services/outfitService.js:104` |

**Độ lệch có chủ ý so với yêu cầu gốc (ghi rõ để khỏi hiểu lầm):**
yêu cầu nói "vision timeout 45s với retry thật". Một lần vision 45s + 1
lần retry strict-prompt không thể nhét vừa guard 50s (và `maxDuration`
60s của Vercel). Nên **45s là ngân sách của CẢ giai đoạn vision**:
lần 1 tối đa 20s + retry strict tối đa 15s + parse, tổng ≤ 45s, nằm gọn
trong guard 50s. Retry giờ **thật sự chạy được** (trước đây 7.7s + retry
không bao giờ kịp).

**Luồng outfit vẫn async (không đổi thành sync):**

| Chỗ | Cũ | Mới | File:dòng |
|---|---|---|---|
| Poll delay client | 1.8s | **3s** | `src/services/outfitService.js:64` |
| Deadline job | 18 phút | **30 phút** | `src/services/outfitService.js:65` |
| Ngưỡng re-invoke job đang chạy | 12s | **20s** | `netlify/functions/generateOutfits-background.js` |
| Job stale | 18 phút | **30 phút** | `netlify/functions/getOutfitGenerationJob.js:6` (`STALE_MS`), `netlify/functions/lib/outfit/jobCore.js` (`isStaleJob` mặc định) |

---

## 3. Danh mục: thêm `dresses` + `outerwear` (7 nhóm)

Trước đây chỉ 5 nhóm: váy/đầm bị gộp vào `pants`, áo khoác/blazer bị gộp
vào `tops` nên AI và form đều phân loại sai.

- `CATEGORIES` giờ có 7 nhóm: `tops, pants, dresses, outerwear, footwear, accessories, headwear`
  — `src/lib/clothingCategory.js:9`, `netlify/functions/lib/clothingCategory.js`
  (hai file là bản sao của nhau, sửa cả hai).
- Synonym viết lại: `skirt/váy/đầm/dress/áo dài` → `dresses`;
  `jacket/coat/blazer/trench/parka/puffer/áo khoác` → `outerwear`
  (bỏ khỏi `tops`/`pants`); thứ tự khớp đặt `dresses`/`outerwear` trước
  `pants`/`tops` để "áo khoác" không bị "áo" nuốt.
  — `src/lib/clothingCategory.js:16-17`.
- `normalizeCategory(category, type, customType)`: category `tops`/`pants`
  chung chung thì type cụ thể được tinh chỉnh (vd. `pants` + `Váy` →
  `dresses`, `tops` + `Denim jacket` → `outerwear`).
  — `src/lib/clothingCategory.js` (hàm `normalizeCategory`).
- `src/lib/typeMapping.js`: thêm ~22 alias (midi/maxi/slip/shirt/bodycon
  dress, đầm suông/body, áo dài, pleated/A-line/denim/mini/cargo skirt,
  trench coat, parka, puffer, overcoat, áo khoác dạ, turtleneck, linen
  shirt, sweater vest, chino); `jacket/blazer/bomber/windbreaker` chuyển
  từ `tops` sang `outerwear`; `CATEGORY_DEFAULT_TYPES` thêm
  `dresses='Đầm suông'`, `outerwear='Trench coat'`.
- Form thêm 2 danh sách `DRESSES_TYPES` / `OUTERWEAR_TYPES` và 2 khối render
  (tái dùng state fit của tops) — `src/components/wardrobe/CategoryClothingForm.jsx:12-13,397,420`.
- **Tương thích ngược:** đồ cũ trong DB KHÔNG bị viết lại; chỉ lần phân
  tích/nhập mới mới map sang nhóm mới.

Kiểm chứng bằng node: `pants+Váy→dresses`, `tops+Denim jacket→outerwear`,
`pants+Quần jeans→pants`, `tops+Áo thun→tops`, `Áo dài→dresses`,
`getSuggestion('midi dress')→dresses`, `('trench coat')→outerwear`,
`('áo dài')→dresses`, `('denim jacket')→outerwear`,
`('pleated skirt')→dresses`.

**Lỗi phát hiện khi chạy test (đã sửa, xem mục 8):**
`normalizeCategory('shoes', 'Áo thun')` từng trả `tops` vì type mặc định
ghi đè category đồng nghĩa rõ ràng → sửa: category không thuộc
`CATEGORIES` nhưng là synonym rõ ràng thì khớp synonym của category
trước, type chỉ là gợi ý phụ.

---

## 4. Đa dạng outfit (code + prompt, không chỉ comment)

- `itemSelector.js`: phạt đồ đã dùng gần đây **-3 → -6/lần** (tối đa 5 lần),
  cộng điểm đồ chưa dùng; chừa slot bắt buộc cho `dresses`/`outerwear`
  khi tủ có — `netlify/functions/lib/outfit/itemSelector.js:71-73`.
- `enforceBatchDiversity` mới — `netlify/functions/lib/outfit/outfitDeduplicator.js:37-107`:
  fingerprint lõi **loại phụ kiện/mũ** (chỉ áo + quần/váy + giày); tối đa
  **2 lần dùng 1 món trong cùng lô** (`MAX_REUSE_PER_ITEM = 2`); loại
  outfit trùng (occasion + màu chủ đạo) với outfit khác trong lô mà chung
  món lõi; so cả với outfit cũ đã lưu. Nối vào
  `netlify/functions/generateOutfits-background.js:8,99`
  (`finalOutfits = diverse.length ? diverse : (deduped.length ? deduped : rawOutfits)`).
- Prompt `buildGenerateOutfitsPrompt` thêm quy tắc đa dạng 4–7:
  không lặp tổ hợp món lõi, tối đa 2 lần/món, xoay vòng occasion,
  dùng `dresses`/`outerwear` khi tủ có
  — `netlify/functions/lib/aiPrompts.js:61` trở đi.
- `affiliateCore` rule áo khoác sửa để xét cả nhóm `outerwear` mới
  (trước đây chỉ xét trong `tops`, nên áo khoác đã có vẫn bị gợi ý mua)
  — `netlify/functions/lib/affiliateCore.js` (rule 3, biến `coats`).

---

## 5. Phân tích chi tiết hơn (analyzeClothing)

- Prompt `buildAnalyzeClothingPrompt` yêu cầu thêm: `category`
  `dresses|outerwear` + 5 field mới `silhouette`, `fabric_weight`,
  `care_notes`, `colour_harmony`, `style_tags`, kèm quy tắc 8:
  không biết thì `null`/`[]`, không bịa
  — `netlify/functions/lib/aiPrompts.js:12,34,40-44,49`.
- Validate/clamp giống cách validate `colour`/`material` hiện có:
  `silhouette` + `fabric_weight` theo danh sách đóng
  (`SILHOUETTES`, `FABRIC_WEIGHTS` — `netlify/functions/analyzeClothing.js:19-20`);
  `care_notes` sanitize, tối đa 200 ký tự; `colour_harmony` validate màu
  chính theo danh sách màu (tối đa 3) + kiểu harmony theo enum;
  `style_tags` lọc theo `STYLE_TAGS` (tối đa 5)
  — `netlify/functions/analyzeClothing.js:322-326`.
- `AddClothingModal.jsx` `handleSave` giờ merge toàn bộ chi tiết phân
  tích (`pattern, material, fit, silhouette, fabric_weight, care_notes,
  colour_harmony, style_tags, versatility_score, confidence,
  season_suggestion, occasion_tags`) vào `enhanced_metadata` để lưu thật
  — trước đây chỉ bước enhance mới lưu, còn field phân tích nhanh bị mất
  khi bấm Lưu — `src/components/wardrobe/AddClothingModal.jsx:330-338`.

---

## 6. Nhiệm vụ: thêm nhiệm vụ tuần + streak điểm danh

Giữ nguyên 5 nhiệm vụ cũ (server là nguồn tin, claim idempotent, user tự
bấm "Nhận"). Thêm 3 nhiệm vụ tuần + streak — `netlify/functions/lib/missionsCore.js`:

| Mission | Thưởng | Ghi chú |
|---|---|---|
| `weekly_outfits_3` | +5 | Tạo 3 outfit trong tuần (thứ 2 00:00 VN → thứ 2 sau) |
| `weekly_upload_3` | +5 | Thêm 3 món mới trong tuần |
| `weekly_havy_3` | +4 | Chat với Hạ Vy 3 **ngày khác nhau** trong tuần (đếm ngày, không đếm tin) |
| Streak `daily_login` | 2 cơ bản, +1 khi streak ≥ 3, +2 khi streak ≥ 7 (tối đa 4/ngày) | Lưu trong `mission_claims`: `daily_login_streak` + `daily_login_streak_date`; đứt ngày reset về 1 |

- Tuần tính từ thứ 2 00:00 VN (`weekStartKey`); khóa claim theo `weekStart`
  nên sang thứ 2 mới nhận lại được. Đếm tuần: `countOutfitsSince`,
  `countWardrobeSince`, `countHavyDaysSince` (dùng `havy_quota.date_key`)
  — `netlify/functions/lib/missionsCore.js:128,138,149,192-194`.
- `listMissions` trả thêm `streak` cho `daily_login` và `weekStart` cho
  nhiệm vụ tuần; `MissionsPanel.jsx` hiện badge 🔥 khi streak > 0
  — `src/components/MissionsPanel.jsx:64-65`.
- Thưởng vẫn nhỏ, đúng kinh tế credit hiện có.

**Lỗi phát hiện khi chạy test (đã sửa, xem mục 8):** bản đầu tính ngày
bằng `${dateKey}T00:00:00+07:00` rồi `getUTCDay()`/`toISOString()` —
00:00 VN = 17:00 UTC hôm trước nên thứ trong tuần và "hôm qua" đều lệch 1
ngày, streak không bao giờ nối được. Sửa sang toán lịch thuần bằng
`Date.UTC` trên chuỗi `YYYY-MM-DD` (`addDaysKey`/`weekStartKey`).

---

## 7. RAG mới — hybrid semantic (phần cốt lõi)

### Vấn đề cũ
`src/services/ragService.js` chấm điểm từ khóa TF phía client (khớp chuỗi
type/color/occasion/season, TOP_K 12, context tối đa 4500 ký tự). Từ khóa
không hiểu đồng nghĩa ("váy xòe đi tiệc" ~ "đầm dự tiệc" thì không), không
hiểu ngữ nghĩa, và context phụ thuộc hoàn toàn cache client (cache cũ →
gợi ý cả đồ đã xóa). Server chỉ load lại tối đa 200 món cho thẻ affiliate.

### Cơ chế mới — 3 tầng, theo thứ tự

1. **Hard filter (cấu trúc):** suy `category` / `occasion` / `season` từ
   câu hỏi. Chỉ lọc khi tập đã lọc còn ≥ 3 món — ít hơn thì giữ nguyên tủ
   để khỏi trả rỗng oan. Từ khóa ngắn (≤ 3 ký tự sau bỏ dấu, vd. "ao")
   phải khớp nguyên từ để "giày cao gót" không bị lọc nhầm sang áo.
2. **Semantic ranking:** embedding của món đồ bằng **Gemini
   text-embedding-004** (768 chiều, free tier AI Studio, không cần thẻ),
   lưu ở `clothing_items.embedding`; query embed 1 lần rồi xếp hạng bằng
   **cosine similarity**.
3. **Tie-break:** `versatility_score` (từ `enhanced_metadata`) rồi độ mới
   (`created_at`) khi điểm semantic gần nhau.

**Fallback:** món chưa có embedding (NULL) thì dùng lại điểm từ khóa kiểu
`ragService` — **không bao giờ trả rỗng chỉ vì thiếu embedding**.
Embed lỗi (hết quota/mạng) cũng rơi về fallback, không fail chat.

### File mới / đổi

| File | Vai trò |
|---|---|
| `netlify/functions/lib/semanticRag.js` (335 dòng, mới) | `buildEmbeddingText`, `cosineSimilarity`, `embedTexts`, `parseQueryFilters`, `itemMatchesFilters`, `keywordScore`, `hybridRetrieve`, `serializeItemsForPrompt`, `embedAndStoreItem`; hằng `EMBEDDING_MODEL='text-embedding-004'`, `EMBEDDING_DIMS=768`, `TOP_K=12`, `EMBED_TIMEOUT_MS=15_000` |
| `04_embeddings.sql` (87 dòng, mới) | `create extension vector`; `alter table clothing_items add column embedding vector(768)`; index ivfflat `clothing_items_embedding_idx` (`vector_cosine_ops`, lists=100); RPC `match_items(p_user_id, p_query_embedding, p_match_count, p_category, p_occasion, p_season)` — `SECURITY DEFINER` nhưng bên trong ép `user_id = auth.uid()` để không query được tủ người khác; `grant execute ... to authenticated` |
| `netlify/functions/backfillEmbeddings.js` (mới) + `api/backfillEmbeddings.js` (wrapper) | Tạo embedding cho tối đa 20 món/lần: truyền `itemIds` hoặc bỏ trống để lấy 20 món chưa có embedding (cũ nhất trước). Lỗi từng món được nuốt + báo trong kết quả. Key: ưu tiên `GEMINI_API_KEY` hệ thống; `userApiKey` BYOK chỉ dùng thoáng qua, không lưu |
| `netlify/functions/havySuggestOutfit.js:12,123-142,206,234` | Gọi `hybridRetrieve` phía server **trước khi** dựng system prompt; context server được ưu tiên, context client chỉ còn là dự phòng khi server lấy thất bại. Trả thêm `rag_method` (`semantic` / `keyword-fallback` / `filters-only` / `client-fallback`) và `rag_total` trong response. Nhánh affiliate tái dùng tủ đồ RAG vừa load thay vì query lại 200 món |
| `netlify/functions/enhanceClothingAnalysis.js` | Sau khi lưu `enhanced_metadata` (không phải preview), tạo embedding cho món vừa phân tích — best-effort, lỗi embed không làm hỏng kết quả enhance |
| `src/services/wardrobeService.js:189` | Sau khi lưu món mới: fire-and-forget `callApi('backfillEmbeddings', { itemIds: [data.id] }, { timeout: 60_000, retry: false })` — lỗi không chặn việc lưu đồ |
| `src/services/ragService.js` | Giữ nguyên làm **fallback phía client** + ghi chú đầu file giải thích vai trò mới; không xóa |

### Luồng dữ liệu mới (tóm tắt)

```
Lưu món / phân tích chi tiết
  → backfillEmbeddings / enhanceClothingAnalysis
  → embedTexts (text-embedding-004, 1 req/món, free)
  → clothing_items.embedding (vector 768)
Chat với Hạ Vy
  → hybridRetrieve: hard filter → cosine trên embedding
    → tie-break versatility/độ mới
    → món chưa có embedding: keyword fallback
  → serializeItemsForPrompt (tối đa 4500 ký tự, giữ nguyên)
  → system prompt Hạ Vy (rag_method + rag_total trả về client)
```

### Chi phí (free, 100 user)
100 user × ~50 món × 768 số float ≈ **15MB** trong hạn mức DB free
500MB. Embed 1 món ≈ 1 request Gemini free. **Không embed lại mỗi lần
chat** — chỉ embed lúc lưu/phân tích + backfill.

### Cần làm khi có project thật
Chạy `04_embeddings.sql` trong Supabase SQL Editor **sau** `01_schema.sql`
(đã thêm dòng vào `README-SUPABASE-MIGRATION.md`), bật extension `vector`
trong Database → Extensions, chạy `ANALYZE public.clothing_items;` sau
backfill lần đầu, rồi gọi `backfillEmbeddings` 1 lần cho đồ cũ.

---

## 8. Lỗi phát hiện trong lúc kiểm chứng (đã sửa hết)

| # | Lỗi | Sửa |
|---|---|---|
| 1 | `normalizeCategory('shoes', 'Áo thun')` → `tops` (type mặc định nuốt category đồng nghĩa rõ ràng) | Đổi thứ tự ưu tiên trong `normalizeCategory` (cả 2 bản `clothingCategory.js`); test `affiliateCore` từng fail nay pass |
| 2 | `affiliateCore` rule áo khoác chỉ xét trong `tops` → áo khoác đã có (nhóm `outerwear` mới) vẫn bị gợi ý mua | Rule 3 xét cả `by('outerwear')` + `tops` là áo khoác |
| 3 | `weekStartKey`/`addDaysKey` lệch 1 ngày do `+07:00` + `getUTCDay()`/`toISOString()` → streak không nối được, tuần reset sai | Toán lịch thuần bằng `Date.UTC` (`missionsCore.js`) |
| 4 | Comment cũ còn ghi số timeout cũ (8.5s, 7.7s, 4s) ở 3 chỗ | Cập nhật `editOutfit.js`, `lib/aiProviderChain.js`, `lib/geminiService.js` |
| 5 | Test semantic dùng vector 3 chiều trong khi code yêu cầu 768 → cosine trả 0 | Test dùng vector đủ 768 chiều (`tests/unit/semanticRag.test.js`) |

---

## 9. Kiểm chứng (29/11/2026)

- `npm run build`: **PASS** (32.54s; cảnh báo chunk > 500KB đã có từ trước,
  main chunk 533KB).
- `npm test`: **80/80 PASS, 20 file** (trước đây 68/68; thêm 12 test mới:
  3 missions tuần/streak + 7 semanticRag + 2 outfit diversity).
  File test mới: `tests/unit/semanticRag.test.js` (142 dòng);
  `tests/unit/missionsCore.test.js` cập nhật fake Supabase (thêm `.gte` +
  lọc `created_at`/`date_key` + bảng `havy_quota`) và thêm 3 test tuần/streak.
- `node --check`: PASS cho mọi function đã đổi + toàn bộ 33 wrapper `api/*.js`.
- SQL: parse bằng `pglast` — `01_schema.sql` 82, `02_rls.sql` 68,
  `03_storage.sql` 10, `04_embeddings.sql` **5 statements, OK**.
- Bridge Vercel: chạy lại sau khi thêm wrapper mới — `api/go.js` → 302,
  `api/health.js` → 503 degraded (đúng khi chưa set env).
- Đã kiểm chứng bằng node trực tiếp: `normalizeCategory` (shoes/tops/pants),
  `parseQueryFilters` ("váy đi tiệc", "giày cao gót đi làm", "áo khoác mùa đông"),
  `cosineSimilarity`, `buildEmbeddingText`.

### Chưa kiểm chứng được (không có project thật)

- **Đăng nhập / lưu đồ end-to-end ngoài đời thực: CHƯA.** Không có project
  Supabase/Vercel thật, không có key thật.
- Embedding thật với Gemini API, RPC `match_items` chạy trên Postgres thật,
  index ivfflat với dữ liệu thật, backfill 20 món/lần trên tủ thật.
- Hạ Vy trả lời bằng RAG semantic với tủ thật (chỉ mới test logic bằng fake).
- `maxDuration: 60` trên Vercel thật (Hobby chỉ 10s — xem mục 1).
- Remote cover qua optimizer, hydration trình duyệt thật (giới hạn đã biết
  từ trước, không thuộc phạm vi lần này).

---

## 10. Còn lại / bước tiếp theo (chưa làm, không giả vờ đã xong)

1. **Tạo project Supabase + Vercel thật**, set env (xem `.env.local.example`),
   chạy SQL theo thứ tự `01 → 02 → 03 (tùy chọn) → 04`, bật extension
   `vector`, chạy `ANALYZE`, backfill embedding cho đồ cũ, rồi test
   đăng nhập/lưu đồ/Hạ Vy ngoài đời thực.
2. **Vercel Hobby chỉ cho 10s/function** — nếu ở lại Hobby, các function AI
   dài (analyze, generate outfits) vẫn có thể bị cắt ở 10s dù code cho phép
   50s; muốn đủ 60s cần Pro/Fluid, hoặc tách background job sang Vercel
   Cron/Queue (ngoài phạm vi lần này).
3. **Hành vi background function trên Vercel khác Netlify:**
   `generateOutfits-background` vẫn là function thường được gọi rồi trả job
   ngay (poll 3s/30 phút) — chưa chuyển sang Vercel Background Function
   chính thức; cần theo dõi timeout thực tế sau khi deploy.
4. **Phần vẫn mang hơi hướng Netlify:** thư mục `netlify/functions/` + tên
   `toNetlifyHandler` + `netlify.toml` còn nguyên (chỉ là tên gọi, logic
   đã chạy qua bridge Vercel). Dọn tên sau khi deploy Vercel ổn định, không
   dọn vội để tránh vỡ import.
5. Đồ cũ trong DB vẫn mang category cũ (`pants`/`tops`) — chỉ đổi khi phân
   tích lại/nhập mới (cố ý, để tương thích ngược).
6. `ragService.js` phía client vẫn còn — giữ làm fallback, đừng xóa vội cho
   tới khi RAG server chạy ổn định trên production.
7. Bundle chính 533KB (cảnh báo chunk > 500KB) và 0 lazy image vẫn còn —
   ngoài phạm vi lần này.

## 29/11/2026 — Bỏ giới hạn 200 từ của Hạ Vy
- `netlify/functions/havySuggestOutfit.js`: bỏ dòng "tối đa 200 từ" trong HAVY_SYSTEM_PROMPT — Hạ Vy trả lời đầy đủ theo câu hỏi, vẫn ưu tiên ngắn gọn.
- `netlify/functions/lib/geminiService.js`: `havy_chat.max_tokens` 400 → 1500 (400 token là trần kỹ thuật, vẫn cắt câu dài dù đã bỏ giới hạn trong prompt).
- Khóa cứng chống trả lời ngoài thời trang KHÔNG đổi (vẫn từ chối lịch sự câu ngoài thời trang, không y tế/pháp lý/tài chính, không code/toán).
