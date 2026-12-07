# ADR-04 — Tác vụ AI chạy lâu trên Vercel

Ngày: 29/11/2026.

## Quyết định

- `generateOutfits` chạy nền bằng job trong Postgres, client poll `getOutfitGenerationJob`
  (3s/lần, deadline 30 phút). Chưa chuyển sang Vercel Queues/Workflow chính thức.
- `analyzeClothing` đồng bộ với guard 50s (ngân sách vision 45s: 20s lần đầu + 15s retry strict + parse).
- Timeout client `callApi` 60s, server guard 50s, `maxDuration: 60` trong `vercel.json`
  (chỉ có hiệu lực trên Vercel Pro/Fluid — xem ADR-07).
- `cleanupTrigger` chạy bằng Vercel Cron, bảo vệ bằng `CLEANUP_SECRET`.

## Lý do chưa dùng Queues

Chuyển sang Vercel Queues/Workflow cần viết lại luồng job + test lại toàn bộ polling;
trong lượt này ưu tiên giữ luồng job Postgres đang chạy và đã có test. Ghi vào mục chưa làm.
