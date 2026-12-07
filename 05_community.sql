-- ============================================================
-- Lama Stylers — Supabase migration, file 05: COMMUNITY (HUB)
-- Chạy trong Supabase Dashboard → SQL Editor, SAU 01_schema.sql
-- (cần bảng outfits + hàm public.set_updated_at()).
-- Postgres 15. Không cần thẻ.
--
-- Quy tắc:
--  - Bài viết chỉ được tạo qua API server (service_role bypass RLS);
--    client KHÔNG insert trực tiếp vào các bảng này.
--  - Ai cũng đọc được bài status='approved'; chủ bài đọc được bài của
--    mình ở mọi trạng thái; chỉ chủ bài sửa/xóa bài của mình.
--  - Likes / saves / reports / comments chỉ insert qua API server
--    (không có policy insert cho authenticated) — server kiểm tra quyền
--    sở hữu + trạng thái bài trước khi ghi.
--  - Số đếm (likes_count / saves_count / reports_count / comments_count)
--    chỉ server cập nhật (UPDATE ... SET count = (SELECT count(*) ...)).
--  - Đủ 3 reports thì bài tự chuyển status='hidden' (API communityReport
--    đếm sau mỗi lần ghi và cập nhật trạng thái).
--  - Ảnh đăng lên: client đã xóa EXIF trước khi upload (xem ghi chú ở
--    api/communityPost.ts); server chỉ lưu URL, không lưu metadata ảnh.
-- ============================================================

-- ---------- community_posts ----------
create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  outfit_id uuid references public.outfits(id) on delete set null,
  title text not null,
  tags text[] not null default '{}'::text[],
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'hidden')),
  likes_count integer not null default 0 check (likes_count >= 0),
  saves_count integer not null default 0 check (saves_count >= 0),
  reports_count integer not null default 0 check (reports_count >= 0),
  comments_count integer not null default 0 check (comments_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_posts_status_created_idx
  on public.community_posts (status, created_at desc);
create index if not exists community_posts_user_created_idx
  on public.community_posts (user_id, created_at desc);
create index if not exists community_posts_likes_idx
  on public.community_posts (status, likes_count desc, created_at desc);
drop trigger if exists community_posts_set_updated_at on public.community_posts;
create trigger community_posts_set_updated_at
  before update on public.community_posts
  for each row execute function public.set_updated_at();

-- ---------- community_post_items ----------
-- Mỗi item CHỈ có keyword + category — client mở /api/go?market=shopee&q=keyword
-- để tới link affiliate (template nằm trong env server, KHÔNG hardcode,
-- KHÔNG cho dán link tự do).
create table if not exists public.community_post_items (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  keyword text not null,
  category text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists community_post_items_post_idx
  on public.community_post_items (post_id, sort_order);

-- ---------- community_likes ----------
create table if not exists public.community_likes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);
create index if not exists community_likes_post_idx on public.community_likes (post_id);
create index if not exists community_likes_user_idx on public.community_likes (user_id, created_at desc);

-- ---------- community_saves ----------
create table if not exists public.community_saves (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);
create index if not exists community_saves_post_idx on public.community_saves (post_id);
create index if not exists community_saves_user_idx on public.community_saves (user_id, created_at desc);

-- ---------- community_reports ----------
create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);
create index if not exists community_reports_post_idx on public.community_reports (post_id);

-- ---------- community_comments ----------
create table if not exists public.community_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_comments_post_idx
  on public.community_comments (post_id, created_at);
drop trigger if exists community_comments_set_updated_at on public.community_comments;
create trigger community_comments_set_updated_at
  before update on public.community_comments
  for each row execute function public.set_updated_at();

-- ============================================================
-- RLS
-- ============================================================
alter table public.community_posts enable row level security;
alter table public.community_post_items enable row level security;
alter table public.community_likes enable row level security;
alter table public.community_saves enable row level security;
alter table public.community_reports enable row level security;
alter table public.community_comments enable row level security;

-- community_posts: ai cũng đọc bài approved; chủ bài đọc bài của mình.
drop policy if exists community_posts_select on public.community_posts;
create policy community_posts_select on public.community_posts
  for select using (status = 'approved' or auth.uid() = user_id);
-- Chỉ chủ bài sửa/xóa (qua API server vẫn phải kiểm tra lại quyền sở hữu).
drop policy if exists community_posts_update_own on public.community_posts;
create policy community_posts_update_own on public.community_posts
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists community_posts_delete_own on public.community_posts;
create policy community_posts_delete_own on public.community_posts
  for delete using (auth.uid() = user_id);
-- KHÔNG có policy insert cho authenticated: bài chỉ tạo qua API server
-- (service_role bypass RLS, kiểm duyệt tự động ở server).

-- community_post_items: đọc theo bài (bài approved thì ai cũng đọc được).
drop policy if exists community_post_items_select on public.community_post_items;
create policy community_post_items_select on public.community_post_items
  for select using (
    exists (
      select 1 from public.community_posts p
      where p.id = community_post_items.post_id
        and (p.status = 'approved' or p.user_id = auth.uid())
    )
  );

-- community_likes / community_saves: chỉ chủ sở hữu đọc được lượt của mình.
-- (Không có policy insert/delete cho authenticated: chỉ API server ghi.)
drop policy if exists community_likes_select_own on public.community_likes;
create policy community_likes_select_own on public.community_likes
  for select using (auth.uid() = user_id);
drop policy if exists community_saves_select_own on public.community_saves;
create policy community_saves_select_own on public.community_saves
  for select using (auth.uid() = user_id);

-- community_reports: không ai đọc trực tiếp (chỉ server đếm + ẩn bài).
-- (Không có policy nào cho authenticated ngoài mặc định deny.)

-- community_comments: ai cũng đọc comment của bài approved; chủ bài đọc
-- comment của bài mình. Chỉ API server insert (không có policy insert).
drop policy if exists community_comments_select on public.community_comments;
create policy community_comments_select on public.community_comments
  for select using (
    exists (
      select 1 from public.community_posts p
      where p.id = community_comments.post_id
        and (p.status = 'approved' or p.user_id = auth.uid())
    )
  );
