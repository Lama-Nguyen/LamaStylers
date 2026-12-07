# ADR-02 — Supabase thay Firebase hoàn toàn

Ngày: 29/11/2026. Trạng thái: đã thực hiện (ghi đè prompt gốc).

## Quyết định

Prompt gốc yêu cầu giữ Firebase (Auth, Firestore, App Check) và cấm Supabase.
Tyler sửa lại: **loại bỏ hoàn toàn Firebase (BaaS), chuyển sang Supabase**.
Auth, dữ liệu nghiệp vụ, lưu trữ file đều dùng Supabase.

## Phạm vi loại bỏ

- Đã xóa: `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `firebase-functions/`, `backup-firebase/`, `cf-workers/`, `netlify.toml`, `NETLIFY_SETUP.md`, `DEPLOY*.md`, `src/lib/sentry.js` (đi kèm, xem ADR riêng về Sentry — thực ra Sentry thuộc ADR-01, file này chỉ ghi Firebase).
- Code chạy: không còn import hay chuỗi "firebase" trong `src/`, `api/`, `public/`, `tests/`, `package.json`, `vercel.json`, `.env.local.example` (kiểm chứng bằng `grep -ri firebase`, xem báo cáo kiểm chứng).
- Tài liệu cũ nhắc Firebase đã chuyển hết vào `archive/legacy-docs/`; file `archive/pgvector/04_embeddings.sql` chỉ giữ để tham khảo lịch sử, không chạy.
- Test rules Firestore cũ (`tests/integration/firestoreRules.test.js`) đã xóa, thay bằng test RLS Supabase (xem `tests/integration/`).

## Tương đương Supabase

| Firebase cũ | Supabase mới |
|---|---|
| Firebase Auth (email/Google) | Supabase Auth (email/Google, redirect thay popup) |
| Firestore + rules | Postgres + RLS (`02_rls.sql`) |
| Firebase Storage | Supabase Storage (`03_storage.sql`) |
| Firebase Admin SDK (server) | `supabaseAdmin` (service_role, chỉ server) |
| Firestore rules test | Test RLS bằng Supabase client |

## Hệ quả

- Profile user tự tạo bằng Postgres trigger (không còn bootstrap chặn đăng nhập).
- Email user cũ (nếu có trên Firebase) cần reset mật khẩu một lần vì không migrate được hash mật khẩu.
- Giữ Firebase chạy song song 2 tuần sau khi chuyển (khuyến nghị khi có dữ liệu thật) — chưa áp dụng vì chưa có project thật.
