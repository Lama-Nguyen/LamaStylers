# Checklist — Chuyển sang Supabase, tick trước khi public

## Trước khi code
- [ ] Tạo branch mới: `git checkout -b supabase-migration`
- [ ] Backup ZIP / repo hiện tại (đã có `lamastyler-hoan-chinh-main.zip`)
- [ ] Tạo project Supabase Free, region Singapore, lưu database password vào password manager
- [ ] Copy Project URL + anon key + service_role key (service_role chỉ ở Netlify, không commit)

## SQL + Auth
- [ ] Chạy `01_schema.sql` trong SQL Editor → Success
- [ ] Chạy `02_rls.sql` → Success
- [ ] Table Editor thấy: profiles, clothing_items, outfits, notifications, transactions, outfit_generation_jobs, rate_limits…
- [ ] Bật Auth Email, **tắt “Confirm email” lúc đầu**
- [ ] Bật Auth Google, nhập Client ID/Secret, thêm Redirect URLs (Netlify + localhost + Supabase callback)
- [ ] Site URL trong Supabase = domain Netlify thật

## Code
- [ ] `npm install @supabase/supabase-js`
- [ ] Copy file trong gói này vào đúng vị trí, đổi tên bỏ `.supabase`
- [ ] Đổi AuthPage / SettingsPage / StyleAnalysisPage theo FIELD_MAP.md
- [ ] Đổi lastActiveService / mbBankService / creditReceipt / giftCodeReceipt sang Supabase
- [ ] Đổi 36 Netlify Functions theo FUNCTION_MAP.md (bắt đầu từ getAccountStatus, getWardrobe, getNotifications, deleteClothing)
- [ ] Xóa lời gọi bootstrapUserDoc khỏi client
- [ ] Set env local (.env.local) + Netlify (5 biến Supabase + giữ GEMINI / CLOUDINARY / ALLOWED_ORIGINS)
- [ ] `npm run build` pass, `npm run dev` chạy được

## Test trên deploy preview (bắt buộc, làm đủ 12 mục)
- [ ] 1. Đăng ký email mới → vào được app, profile tự tạo (không cần bấm thêm)
- [ ] 2. Đăng xuất → đăng nhập lại email → vẫn vào được, không mất profile
- [ ] 3. Đăng nhập Google → vào được, không bị chặn popup
- [ ] 4. Lưu 1 món đồ (upload ảnh) → list hiện ngay món mới, làm mới trang vẫn còn
- [ ] 5. Xóa 1 món đồ → list mất món đó, khôi phục được trong 30 ngày (nếu có UI)
- [ ] 6. Tạo 1 outfit → job chạy xong, outfit hiện trong list
- [ ] 7. Đánh dấu yêu thích / đánh dấu đã mặc → làm mới trang vẫn giữ
- [ ] 8. Đổi avatar, giới tính, số đo → lưu được, làm mới trang vẫn giữ
- [ ] 9. Nhập key Gemini BYOK → chỉ lưu local, test key chạy được
- [ ] 10. Nhận gift code (nếu có) → Premium hiện đúng, credit không về 0 sau khi thoát app
- [ ] 11. Tạo tài khoản test → xóa tài khoản → đăng nhập lại không được nữa
- [ ] 12. Mở Console (F12) → không có lỗi `permission-denied`, `failed-precondition`, CORS, `invalid-api-key`

## Migrate dữ liệu (nếu có user thật)
- [ ] Đã báo trước cho user: đăng nhập lại 1 lần bằng Google / reset mật khẩu, dữ liệu không mất
- [ ] Chạy export script → có file `firestore-*.json`
- [ ] Map theo email, đối chiếu count(*) từng bảng Firestore vs Supabase
- [ ] Test 3 user thật (1 Google, 1 email, 1 Premium) đăng nhập lại → dữ liệu cũ hiện đủ

## Deploy production
- [ ] Merge branch vào main, Netlify deploy production thành công
- [ ] `curl https://<site>.netlify.app/api/health` trả `ok`
- [ ] Test lại 12 mục trên ở domain thật
- [ ] Bật GitHub Actions keep-alive Supabase (thêm 2 Secrets)
- [ ] Giữ Firebase chạy song song 2 tuần, chưa xóa

## Sau 2 tuần ổn định
- [ ] Xóa Firebase project (chỉ sau khi đã chắc chắn không cần quay lại)
- [ ] `npm uninstall firebase firebase-admin`
- [ ] Xóa env Firebase khỏi Netlify
- [ ] Xóa cột `firestore_id` khỏi các bảng Supabase
- [ ] Bật lại “Confirm email” trong Supabase Auth nếu muốn
