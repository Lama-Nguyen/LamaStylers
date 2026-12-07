-- ============================================================
-- Lama Stylers — Supabase migration, file 03: STORAGE
-- Chạy SAU 01 + 02. Đây là Phase 2 (tùy chọn).
--
-- Phase 1 (khuyến nghị): GIỮ Cloudinary cho ảnh, như hiện tại.
--   Lý do: Cloudinary Free 25 credits/tháng đã đủ cho 100 user
--   dùng vừa phải, và code upload đã chạy. Đừng đổi ảnh cùng lúc
--   với đổi Auth + DB — đổi 1 thứ 1 lần, test xong mới đổi tiếp.
--   Khi đó KHÔNG cần chạy file này, chỉ cần 01 + 02.
--
-- Phase 2 (khi muốn bỏ Cloudinary): chạy file này, rồi đổi
--   wardrobeService sang upload Supabase Storage (đã có code mẫu
--   trong src/services/wardrobeService.supabase.js, hàm
--   uploadClothingImageSupabase). Supabase Storage free 1GB,
--   đủ cho ~100 user × 30 món × 0,3MB ≈ 0,9GB — sát giới hạn,
--   nên vẫn phải resize ≤800px / ≤300KB trước khi upload.
-- ============================================================

-- Tạo bucket riêng cho ảnh tủ đồ. Public: false (chỉ owner đọc qua
-- signed URL / policy). Nếu muốn ảnh load nhanh không cần ký từng
-- lần, có thể đặt public = true, nhưng khi đó ai có link cũng xem
-- được — chỉ dùng public nếu bạn chấp nhận điều đó.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'clothing-images',
  'clothing-images',
  false,
  5242880,  -- 5MB, code client đã resize xuống ≤300KB trước
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- RLS cho storage.objects: path bắt đầu bằng <uid>/...
-- Ví dụ: <uid>/clothing/<uuid>.jpg
create policy "storage clothing read own"
  on storage.objects for select
  using (bucket_id = 'clothing-images' and auth.uid()::text = split_part(name, '/', 1));

create policy "storage clothing insert own"
  on storage.objects for insert
  with check (bucket_id = 'clothing-images' and auth.uid()::text = split_part(name, '/', 1));

create policy "storage clothing update own"
  on storage.objects for update
  using (bucket_id = 'clothing-images' and auth.uid()::text = split_part(name, '/', 1));

create policy "storage clothing delete own"
  on storage.objects for delete
  using (bucket_id = 'clothing-images' and auth.uid()::text = split_part(name, '/', 1));

create policy "storage avatars read own"
  on storage.objects for select
  using (bucket_id = 'avatars' and auth.uid()::text = split_part(name, '/', 1));

create policy "storage avatars insert own"
  on storage.objects for insert
  with check (bucket_id = 'avatars' and auth.uid()::text = split_part(name, '/', 1));

create policy "storage avatars update own"
  on storage.objects for update
  using (bucket_id = 'avatars' and auth.uid()::text = split_part(name, '/', 1));

create policy "storage avatars delete own"
  on storage.objects for delete
  using (bucket_id = 'avatars' and auth.uid()::text = split_part(name, '/', 1));
