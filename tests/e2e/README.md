# E2E — Lama Stylers v3.0.0 (Playwright)

## Chạy

```bash
# 1. Cài trình duyệt (lần đầu)
npx playwright install chromium

# 2. Build với env GIẢ (app throw nếu thiếu VITE_SUPABASE_* — xem ghi chú)
VITE_SUPABASE_URL=https://dummy.supabase.co \
VITE_SUPABASE_ANON_KEY=e2e-dummy-anon-key \
npm run build

# 3. Chạy toàn bộ E2E (desktop 1440px + mobile 375px)
npm run test:e2e

# Chỉ 1 file / 1 project:
npx playwright test tests/e2e/background-removal.spec.js --project=desktop
```

Config: `playwright.config.js` (webServer = `vite preview` port 4173).

## Môi trường test — session giả, KHÔNG phải đăng nhập thật

App dùng Supabase thật làm auth. Sandbox không có project/key thật nên test
dùng **session giả** (`tests/e2e/helpers.js`):

- Build với `VITE_SUPABASE_URL=https://dummy.supabase.co` để `src/services/supabase.js`
  không throw lúc import (thiếu env là app trắng trang — xem "Phát hiện" dưới).
- `stubAuth(page)` chèn session vào localStorage trước khi app load:
  key `sb-dummy-auth-token`, JWT tự ký hết hạn năm 2100.
  Supabase-js không verify chữ ký JWT phía client nên `getSession()` trả về
  user giả → qua được `ProtectedRoute`.
- Mọi request về `dummy.supabase.co` và `/api` đều thất bại mạng — đúng như
  kỳ vọng: các luồng cần backend thật được ghi **BLOCKED**, chỉ khẳng định
  UI "không crash + báo lỗi thân thiện".

## Test có gì

| File | Luồng |
|---|---|
| `app-load.spec.js` | Load `/` (AuthPage), redirect `/home` khi chưa login, `/privacy-policy` |
| `navigation.spec.js` | 6 tab BottomNav + đủ 6 tab |
| `wardrobe.spec.js` | Trang Tủ đồ, mở modal thêm đồ, upload ảnh mẫu |
| `background-removal.spec.js` | Tách nền thật trên Chromium (model ~44MB, timeout 300s), hoàn tác |
| `auth-forms.spec.js` | Đăng nhập sai, GiftCode sai |
| `community-havy.spec.js` | Trang Cộng đồng, mở chat Hạ Vy + gửi tin, modal Feedback |

Bằng chứng: `tests/e2e/evidence/` (screenshot + `bg-removal-timings.json`).
Báo cáo: `docs/BAO-CAO-E2E.md`.

## Phát hiện quan trọng (ghi trong BAO-CAO-E2E.md)

1. **App trắng trang nếu thiếu env**: `src/services/supabase.js` throw ở
   top-level khi thiếu `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` — lỗi này
   xảy ra lúc import module nên ErrorBoundary không bắt được, trang trắng
   hoàn toàn, không có thông báo thân thiện nào.
2. **Không có backend thật** nên đăng nhập / lưu đồ / AI / Hạ Vy / cộng đồng /
   RAG Upstash Vector đều BLOCKED — cần project Supabase + Vercel + Upstash thật
   và env đầy đủ (xem `.env.local.example`) mới mở khóa được.
