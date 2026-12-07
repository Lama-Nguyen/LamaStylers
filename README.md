# Lama Stylers v3.1 — Vercel + Supabase + Upstash Vector

Tủ đồ số, AI phối outfit, trợ lý Hạ Vy, phân tích phong cách, cộng đồng outfit.
Rebuild từ bản v2.2.9: **Firebase, Netlify, Sentry đã loại bỏ hoàn toàn**;
BaaS là Supabase, RAG là Upstash Vector free, host là Vercel.

## Chạy local

```bash
cp .env.local.example .env.local   # điền biến, KHÔNG commit file .env thật
npm install
npm run dev                        # frontend Vite
npm run dev:api                    # API qua Vercel CLI (cần đăng nhập Vercel)
```

## Test & kiểm tra

```bash
npm run typecheck   # tsc strict cho api/
npm run lint        # eslint api + src + tests
npm test            # unit + integration
npm run build       # vite build
```

## Deploy Vercel

1. Tạo project Vercel từ repo/thư mục này.
2. Nhập biến môi trường theo `.env.local.example` (Supabase, Upstash Vector, Gemini,
   Cloudinary, SePay, affiliate, Telegram, CLEANUP_SECRET). Upstash: cài integration
   Upstash Vector từ Vercel Marketplace để nó tự chèn `UPSTASH_VECTOR_REST_URL` /
   `UPSTASH_VECTOR_REST_TOKEN`, rồi tạo index 768 chiều trong Upstash console.
3. Deploy. `maxDuration: 60` chỉ có hiệu lực trên Pro (Hobby giới hạn 10s).

## Thứ tự chạy SQL trên Supabase (SQL Editor)

`01_schema.sql` → `02_rls.sql` → `03_storage.sql` → `05_community.sql`.
File `archive/pgvector/04_embeddings.sql` đã ngừng dùng (RAG chuyển sang vector DB
ngoài Postgres). File `archive/weaviate/` giữ code RAG Weaviate cũ (đã thay bằng
Upstash Vector ngày 29/11/2026, xem `docs/adr/08-upstash-vector-rag.md`).

## Quyết định quan trọng (xem docs/adr/)

- Supabase thay Firebase hoàn toàn (theo yêu cầu của Tyler, ghi đè prompt gốc).
- Upstash Vector free cho RAG (10.000 query/update/ngày, 1 GB dữ liệu; fallback Supabase trực tiếp).
- Thời tiết: nguồn chính Open-Meteo (không key, không đăng ký; ghi nguồn "Dữ liệu thời tiết: Open-Meteo" trong chat Hạ Vy), WeatherAPI chỉ còn là fallback tùy chọn khi có `WEATHERAPI_KEY`.
- Resend đã gỡ, Hạ Vy không giới hạn 200 từ. FAL removeBackground (trả phí) đã gỡ và **được thay bằng tách nền miễn phí chạy ngay trên trình duyệt** (`@imgly/background-removal`, model isnet_quint8 ~40MB tải 1 lần, không API key, không upload ảnh) — xem `src/services/backgroundRemovalService.js`.
- UI Atelier, bottom nav 6 tab (Cộng đồng thay Yêu thích).
- Mọi thứ free, không cần thẻ, cho 100 user.
