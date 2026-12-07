# ADR-01 — Kiến trúc tổng thể trên Vercel (Supabase + Upstash Vector + Cloudinary)

Ngày: 29/11/2026. Trạng thái: đã quyết định (ghi đè prompt gốc theo yêu cầu của Tyler).

## Quyết định

- Hosting + API: **Vercel** duy nhất. Frontend Vite build tĩnh, API là Vercel Functions trong `api/*.ts` (TypeScript strict), không còn Netlify, không còn lớp bridge giả lập event Netlify.
- Auth + dữ liệu nghiệp vụ + lưu trữ file: **Supabase** (Auth, Postgres + RLS, Storage). **Firebase bị loại bỏ hoàn toàn** — đây là sửa đổi của Tyler ghi đè prompt gốc (prompt gốc nói giữ Firebase và "Supabase: Không dùng"; quyết định mới là ngược lại).
- Vector/RAG: **Upstash Vector (gói free)** — xem ADR-08 (thay ADR-03 Weaviate ngày 29/11/2026).
- Ảnh: **Cloudinary** giữ nguyên (ký upload ở server, resize/nén/CDN).
- AI: Gemini (chính, free qua AI Studio), OpenRouter và XTRouter dự phòng. **FAL removeBackground đã gỡ** (trả phí, không có free tier — vi phạm yêu cầu tối cao).
- Thanh toán: SePay (QR VietQR, webhook HMAC). Thông báo: **Resend đã gỡ** theo yêu cầu trước của Tyler (premium chỉ tạo notification trong app); góp ý vẫn gửi Telegram.
- Lỗi: logger có cấu trúc, đọc qua log Vercel. **Sentry bỏ hoàn toàn.**

## Luồng request

Client (React) → Vercel Function `api/*.ts` → Supabase (Postgres/Storage/Auth qua service_role ở server, anon key + RLS ở client) và/hoặc Upstash Vector (chỉ vector) và/hoặc Gemini/Cloudinary. Mọi thao tác đặc quyền (cộng credit, webhook SePay, nhận nhiệm vụ, duyệt bài) chỉ chạy ở server.

## Tác vụ AI chạy lâu

- `generateOutfits` chạy nền bằng job trong Postgres (`outfit_generation_jobs`), client poll `getOutfitGenerationJob` (3s/lần, deadline 30 phút). Trên Vercel đây là function thường với maxDuration 60 (cần Pro — xem ADR-07); chưa chuyển sang Vercel Queues/Workflow chính thức (ghi trong mục chưa làm).
- `cleanupTrigger` chạy bằng Vercel Cron, bảo vệ bằng `CLEANUP_SECRET`.

## Giả định (mục 12 prompt)

- Chưa có project Supabase/Vercel/Upstash Vector thật nên chưa migrate dữ liệu thật; dữ liệu cũ trên Firebase (nếu có user thật) chưa được chuyển — cần tạo project rồi chạy script export/import, chưa làm trong lượt này.
- Vercel: bắt đầu Hobby, nâng Pro khi hàm AI chạm trần 10s (xem ADR-07).
- Affiliate: Shopee + Lazada qua env template; chưa có link thật thì ẩn nút Mua.
- Cộng đồng: bài mặc định công khai sau kiểm duyệt tự động; ảnh người thật chỉ khi user chọn đăng; không cho đăng ảnh có mặt người nếu chưa được chọn.
- Chi phí AI: giữ free (Gemini free tier) cho 100 user; chưa có ngân sách cho 500 user đồng thời như prompt mục 6.
