# ADR-08 — RAG bằng Upstash Vector (gói free), thay Weaviate

Ngày: 29/11/2026. Trạng thái: đã thực hiện (thay thế ADR-03).

## Quyết định

RAG của Hạ Vy chuyển từ Weaviate Cloud sang **Upstash Vector gói free**.
Dữ liệu gốc vẫn nằm ở Supabase; Upstash Vector chỉ giữ vector + metadata
để tìm ngữ nghĩa, có thể tái tạo từ Supabase bằng script
`api/backfillUpstash.ts`. Code Weaviate cũ giữ trong `archive/weaviate/`.

## Vì sao đổi

- Upstash có **integration chính thức trên Vercel Marketplace**: cài xong tự
  chèn `UPSTASH_VECTOR_REST_URL` + `UPSTASH_VECTOR_REST_TOKEN` vào env của
  project Vercel, khỏi copy key tay (đúng nhu cầu của Tyler: không phải đi
  kiếm API nữa).
- Serverless qua HTTP/REST, hợp với Vercel Functions (không cần giữ kết nối
  dài như client Weaviate).
- **Không bị tạm dừng sau 7 ngày không dùng** như Weaviate Cloud free — app
  ít user không lo cluster ngủ rồi phải bật lại tay.
- SDK chính thức `@upstash/vector` có sẵn cho TypeScript, hỗ trợ filter
  metadata kiểu SQL (`userId = '...' AND kind = '...'`), khớp hành vi lọc
  cứng của bản Weaviate cũ.

## Số liệu gói free đã kiểm chứng (upstash.com/vector, đọc 29/11/2026)

- Miễn phí vĩnh viễn, không cần thẻ: **10.000 query/update/ngày**,
  **1 GB dữ liệu**, tối đa 1.536 chiều, 100 namespace, 10 index free.
- Pay-as-you-go sau free: $0,40 / 100.000 request, $0,25 / GB lưu trữ
  (không có overage billing tự động — hết free thì request lỗi chứ không
  tự trừ tiền).
- Không tạm dừng vì không hoạt động.

Đối chiếu nhu cầu: 100 user × 50 món = ~5.000 vector (+ outfit + bài cộng
đồng), vector 768 chiều × 4 byte ≈ 15 MB — thừa xa 1 GB. Query: mỗi lượt
chat Hạ Vy tốn 1 query + mỗi món lưu tốn 1 upsert, dưới 10.000/ngày với
quy mô này.

## Thiết kế

- Index Upstash (tạo 1 lần trong console hoặc khi cài integration):
  dimension **768** (Gemini text-embedding-004), similarity cosine.
  SDK không tự tạo index — `ensureIndex()` chỉ kiểm tra `dimension` qua
  `index.info()` và báo lỗi rõ nếu index chưa tồn tại hoặc sai số chiều.
- `api/_lib/upstashVector.ts`: SDK `@upstash/vector` 1.2.6, env
  `UPSTASH_VECTOR_REST_URL` + `UPSTASH_VECTOR_REST_TOKEN`, metadata mỗi
  vector: itemId, userId, kind (clothing|outfit|post), text, category,
  occasion, color. Retry 1 lần cho lỗi mạng/5xx, không retry 4xx.
- `api/havySuggestOutfit.ts`: tìm similar bằng Upstash Vector trước
  (`rag_method: 'upstash'`); **fallback bắt buộc giữ nguyên**: khi Upstash
  lỗi/timeout/thiếu env thì dùng ngữ cảnh tủ đồ trực tiếp từ Supabase
  (tối đa 200 món) và vẫn trả lời được.
- `api/backfillUpstash.ts`: tối đa 20 item/lần, lỗi từng món không dừng lô,
  chạy lại idempotent (upsert theo id).
- `api/enhanceClothingAnalysis.ts`: embed món mới phân tích rồi upsert
  (best-effort, lỗi không làm hỏng kết quả enhance).

## Kế hoạch dự phòng

- Upstash down → fallback Supabase trực tiếp (mất phần xếp hạng ngữ nghĩa,
  vẫn đúng tủ đồ thật).
- Vượt giới hạn free → chạy lại `backfillUpstash` sau khi nâng cấp hoặc
  dọn vector cũ (dữ liệu gốc không mất vì nằm ở Supabase).
- Cần đổi vector DB khác → viết lại `api/_lib/upstashVector.ts` theo cùng
  interface (`upsertItem` / `searchSimilar` / `embedTexts` /
  `embedAndUpsertItem`); code Weaviate cũ còn trong `archive/weaviate/`.

## Lưu ý

- Upstash Vector KHÔNG thay được Supabase: nó chỉ là vector DB, không có
  Auth, không lưu dữ liệu nghiệp vụ, không chạy function.
- Metadata mỗi vector giới hạn 48 KB — metadata hiện tại (text + vài field
  ngắn) nhỏ hơn rất nhiều nên an toàn.
- Chưa test live: chưa có project Upstash/Vercel/Supabase thật, nên luồng
  RAG Upstash + backfill chưa chạy thử end-to-end (xem BAO-CAO-KIEM-CHUNG).
