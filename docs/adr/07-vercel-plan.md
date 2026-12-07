# ADR-07 — Gói Vercel: Hobby trước, Pro khi cần

Ngày: 29/11/2026.

## Số liệu đã biết

- Vercel Hobby giới hạn Serverless Function ở **10s**; `maxDuration: 60` trong
  `vercel.json` chỉ có hiệu lực trên Pro/Fluid.
- Các hàm AI (analyze, generate outfits, havy chat) cần tới 50s guard nên sẽ bị
  cắt ở 10s trên Hobby.

## Quyết định

- Bắt đầu với **Hobby** (free, không thẻ) để deploy và kiểm tra luồng cơ bản.
- Nâng lên **Pro** khi hàm AI chạm trần 10s ngoài đời thực, hoặc chuyển các hàm AI
  nặng sang Vercel Queues/Workflow.
- Tyler chưa chốt mua Pro — đây là giả định ghi rõ, không phải quyết định mua.
- Vercel Cron (cleanupTrigger) có trên Hobby với giới hạn riêng; kiểm tra lại khi deploy thật.
