# ADR-06 — Kiểm soát chi phí AI (giữ free cho 100 user)

Ngày: 29/11/2026.

## Quyết định

- Model chính: Gemini free qua AI Studio (không thẻ). Fallback: OpenRouter :free, XTRouter.
  Gemini Pro chỉ dùng cho Premium khi có key (không bật mặc định).
- Quota Hạ Vy theo gói (free/premium) kiểm tra ở server (`havyQuotaPolicy`).
- Quota tạo outfit theo ngày + credit, kiểm tra ở server; hết lượt hiện `QuotaResetBanner`.
- Embedding: Gemini text-embedding-004 (free), chỉ nhúng 1 lần khi lưu/phân tích món đồ,
  backfill theo lô tối đa 20 item/lần gọi.
- Ảnh: Cloudinary free 25 credit/tháng; sửa lỗi tải ảnh 2 lần (analyze rồi lưu lại)
  bằng cách tái dùng ảnh đã upload (xem báo cáo lỗi trước).
- Không dùng dịch vụ trả phí nào: FAL removeBackground đã gỡ, Resend đã gỡ,
  Mistral/XTRouter + Gemini Pro không nằm trong chuỗi free.
- Credit không tự cấp; user bấm "Nhận" nhiệm vụ, chống nhận trùng bằng transaction server.
- Rate limit theo uid/ngày + giới hạn toàn hệ thống cho các hàm AI nặng.
