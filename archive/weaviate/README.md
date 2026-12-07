# Archive — Weaviate (đã thay bằng Upstash Vector, 29/11/2026)

Hai file này là lớp RAG cũ dùng **Weaviate Cloud (gói free)**, đã ngừng dùng
từ bản v3.1.0. Giữ lại để đối chiếu, KHÔNG còn code nào import chúng
(grep `weaviate` trong `api/` và `src/` = 0 kết quả).

- `weaviate.ts` — client Weaviate bằng fetch thuần (collection
  `LamaStylersItem`, env `WEAVIATE_URL` + `WEAVIATE_API_KEY`).
- `backfillWeaviate.ts` — script backfill embedding vào Weaviate.

## Vì sao đổi sang Upstash Vector

- Upstash có **integration chính thức trên Vercel Marketplace**: cài xong tự
  chèn `UPSTASH_VECTOR_REST_URL` + `UPSTASH_VECTOR_REST_TOKEN` vào env,
  khỏi copy key tay.
- Serverless qua HTTP, hợp với Vercel Functions hơn client Weaviate.
- Gói free: 10.000 query/update/ngày, 1 GB dữ liệu, không cần thẻ — và
  **không bị tạm dừng sau 7 ngày không dùng** như Weaviate Cloud free.
- Số chiều giữ nguyên 768 (Gemini text-embedding-004), hành vi RAG giữ
  nguyên: hard filter theo user/kind + fallback bắt buộc về tủ đồ Supabase
  trực tiếp khi vector lỗi/thiếu env.

## File thay thế

- `api/_lib/upstashVector.ts` (SDK chính thức `@upstash/vector`)
- `api/backfillUpstash.ts`
- Quyết định đầy đủ: `docs/adr/08-upstash-vector-rag.md` (ADR-03 cũ được
  đánh dấu đã thay thế).

## Lưu ý khi quay lại (nếu cần)

Dữ liệu gốc vẫn nằm ở Supabase nên có thể backfill lại vào bất kỳ vector DB
nào. Muốn dùng lại Weaviate thì khôi phục 2 file này về `api/` và đổi lại
import trong `api/havySuggestOutfit.ts`, `api/enhanceClothingAnalysis.ts`,
`api/backfillUpstash.ts` — nhưng phải tự set lại env `WEAVIATE_URL` /
`WEAVIATE_API_KEY` (đã xóa khỏi `.env.local.example`).
