# ADR-03 — RAG bằng Weaviate Cloud (gói free), thay pgvector

> **Trạng thái: ĐÃ THAY THẾ ngày 29/11/2026 bởi ADR-08 (Upstash Vector).**
> File này giữ lại làm lịch sử. Code Weaviate đã chuyển vào `archive/weaviate/`.

Ngày: 29/11/2026. Trạng thái: đã thực hiện.

## Quyết định

RAG của Hạ Vy chuyển từ pgvector (trong Postgres) sang **Weaviate Cloud gói free**.
Dữ liệu gốc vẫn nằm ở Supabase; Weaviate chỉ giữ vector + metadata để tìm ngữ nghĩa,
có thể tái tạo từ Supabase bằng script `api/backfillWeaviate.ts`.

## Số liệu gói free đã kiểm chứng (docs.weaviate.io + weaviate.io/pricing, đọc 29/11/2026)

- Miễn phí vĩnh viễn, không cần thẻ: 1 cluster / user, **100.000 object**, 1 GB memory, 10 GB disk.
- 1 collection, tối đa 3 tenant.
- Embedding service: 2.000 request/ngày. Query Agent: 1.000 request/tháng.
- Cluster tạm dừng sau **7 ngày không hoạt động**, dữ liệu được giữ, bật lại được từ console.
- Nâng cấp lên trả phí bất cứ lúc nào không mất dữ liệu.

Đối chiếu nhu cầu: 100 user × 50 món = ~5.000 object (+ outfit + bài cộng đồng),
thừa xa giới hạn 100.000. Embedding: mỗi món nhúng 1 lần khi lưu + backfill theo lô,
dưới 2.000 req/ngày với quy mô này.

## Thiết kế

- Collection `LamaStylersItem`, vectorizer none (vector do Gemini text-embedding-004 tạo,
  768 chiều, giống trước đây). Properties: itemId, userId, kind (clothing|outfit|post),
  text, category, occasion, color.
- `api/_lib/weaviate.ts`: kết nối `WEAVIATE_URL` + `WEAVIATE_API_KEY` bằng fetch thuần
  (không thêm dependency), timeout 8s, retry 1 lần.
- `api/havySuggestOutfit.ts`: tìm similar bằng Weaviate trước; **fallback bắt buộc**:
  khi Weaviate lỗi/timeout/thiếu env thì dùng ngữ cảnh tủ đồ trực tiếp từ Supabase
  (tối đa 200 món) và vẫn trả lời được.
- `04_embeddings.sql` (pgvector) đã chuyển vào `archive/pgvector/`, không còn code nào dùng
  `match_items` RPC hay `semanticRag`.

## Kế hoạch dự phòng

- Weaviate down → fallback Supabase trực tiếp (mất phần xếp hạng ngữ nghĩa, vẫn đúng tủ đồ thật).
- Vượt 100.000 object hoặc cluster bị xóa → chạy lại `backfillWeaviate` từ Supabase
  (dữ liệu gốc không mất).
- Cần tìm vector mà không muốn thêm dịch vụ → quay lại pgvector bằng `archive/pgvector/04_embeddings.sql`
  (phải viết lại lib, không làm sẵn).

## Lưu ý

- Weaviate KHÔNG thay được Firebase/Supabase: nó chỉ là vector DB, không có Auth,
  không lưu dữ liệu nghiệp vụ, không chạy function. Vì vậy vẫn cần Supabase làm BaaS chính.
