-- ============================================================
-- Lama Stylers — Supabase migration, file 01: SCHEMA
-- Chạy trong Supabase Dashboard → SQL Editor, theo thứ tự:
--   01_schema.sql → 02_rls.sql → 03_storage.sql
-- Postgres 15. Không cần thẻ. Free: 500MB DB, 1GB Storage,
-- 50.000 MAU. Project free pause sau 7 ngày không hoạt động
-- → xem README.md mục Keep-alive (GitHub Actions ping 5 ngày/lần).
-- ============================================================
-- Quy ước:
--  - id: uuid, tự sinh. legacy_id: id ổn định cũ (nếu có),
--    chỉ để đối chiếu lúc migrate, xóa sau khi migrate xong.
--  - user_id: uuid, trỏ auth.users(id).
--  - created_at / updated_at: timestamptz, mặc định now().
--  - deleted_at: soft-delete, null = còn dùng (giữ đúng logic cũ
--    where deleted_at is null trong wardrobeService).
--  - JSONB cho các field AI / measurements, giữ nguyên shape cũ.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- profiles (thay users/{uid}) ----------
-- Được tạo TỰ ĐỘNG bằng trigger khi có user mới trong auth.users
-- (xem cuối file). Không cần gọi bootstrapUserDoc từ client nữa.
-- Đây là điểm sửa lỗi đăng nhập lớn nhất: đăng nhập không còn bị
-- chặn bởi việc tạo profile.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  name text,
  avatar_url text,
  avatar_public_id text,           -- còn dùng Cloudinary ở Phase 1
  gender text check (gender in ('male','female','other')),
  body_measurements jsonb,         -- {height, weight, chest, waist, hips, ...}
  user_gemini_key text,            -- xem ghi chú bảo mật ở README: chỉ nên
                                   -- lưu localStorage; cột này để trống trừ khi
                                   -- bạn chấp nhận rủi ro và mã hóa. Mặc định
                                   -- code mới KHÔNG sync key lên đây.
  credits integer not null default 0 check (credits >= 0),
  is_premium boolean not null default false,
  premium_expiry timestamptz,
  premium_source text,
  premium_package text,
  premium_activated_at timestamptz,
  last_credit_date date,
  first_upload_credited boolean not null default false,
  mission_claims jsonb not null default '{}'::jsonb,
  last_active_at timestamptz,
  fcm_token text,
  legacy_id text unique,        -- id ổn định cũ, để đối chiếu migrate
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists profiles_email_idx on public.profiles (email);
create index if not exists profiles_legacy_id_idx on public.profiles (legacy_id);

-- Trigger: tạo profile khi Auth tạo user mới.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'name',
             new.raw_user_meta_data ->> 'full_name',
             split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Cập nhật updated_at tự động.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Hàm cộng/trừ credits nguyên tử.
-- Chỉ service_role được gọi (RLS chặn client, xem 02_rls.sql).
create or replace function public.add_credits(p_user_id uuid, p_amount integer)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare v_credits integer;
begin
  update public.profiles
  set credits = greatest(0, credits + p_amount)
  where id = p_user_id
  returning credits into v_credits;
  if v_credits is null then
    raise exception 'profile not found: %', p_user_id;
  end if;
  return v_credits;
end;
$$;

-- ---------- clothing_items ----------
create table if not exists public.clothing_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  image_url text not null,
  image_public_id text,            -- Cloudinary public_id (Phase 1)
  storage_path text,               -- Supabase Storage path (Phase 2, khi bỏ Cloudinary)
  type text,
  category text,
  display_name text,
  custom_type text,
  color text,                      -- string đã phẳng hóa, không lưu object
  season text,
  occasion text,
  analysis_type text,              -- 'manual' | 'ai' | ...
  enhanced_metadata jsonb,
  measurements jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  expires_at timestamptz,          -- soft-delete 30 ngày rồi cron xóa hẳn
  legacy_id text unique
);
-- Index cho (userId, deletedAt, createdAt desc).
create index if not exists clothing_items_user_created_idx
  on public.clothing_items (user_id, created_at desc) where deleted_at is null;
create index if not exists clothing_items_user_deleted_idx
  on public.clothing_items (user_id, deleted_at, created_at desc);
drop trigger if exists clothing_items_set_updated_at on public.clothing_items;
create trigger clothing_items_set_updated_at
  before update on public.clothing_items
  for each row execute function public.set_updated_at();

-- ---------- outfits ----------
create table if not exists public.outfits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  root_outfit_id uuid references public.outfits(id) on delete set null,
  items jsonb not null default '[]'::jsonb,   -- danh sách item id + vị trí
  title text,
  occasion text,
  season text,
  style text,
  is_favorite boolean not null default false,
  worn_count integer not null default 0,
  last_worn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  legacy_id text unique
);
create index if not exists outfits_user_created_idx
  on public.outfits (user_id, created_at desc);
create index if not exists outfits_user_fav_idx
  on public.outfits (user_id, is_favorite, created_at desc);
create index if not exists outfits_root_idx
  on public.outfits (root_outfit_id, created_at desc);
drop trigger if exists outfits_set_updated_at on public.outfits;
create trigger outfits_set_updated_at
  before update on public.outfits
  for each row execute function public.set_updated_at();

-- ---------- favorites (giữ bảng riêng như cũ; nếu chỉ fav outfit thì
-- dùng luôn outfits.is_favorite, bảng này để tương thích code cũ) ----------
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  outfit_id uuid references public.outfits(id) on delete cascade,
  item_id uuid references public.clothing_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  legacy_id text unique
);
create index if not exists favorites_user_idx on public.favorites (user_id, created_at desc);

-- ---------- outfit_feedback ----------
create table if not exists public.outfit_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  outfit_id uuid not null references public.outfits(id) on delete cascade,
  liked boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, outfit_id)
);
drop trigger if exists outfit_feedback_set_updated_at on public.outfit_feedback;
create trigger outfit_feedback_set_updated_at
  before update on public.outfit_feedback
  for each row execute function public.set_updated_at();

-- ---------- notifications ----------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  message text not null default '',
  type text not null default 'info',
  link text,
  image text,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  legacy_id text unique
);
create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

-- ---------- transactions (SePay) ----------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_code text not null,
  package_id text,
  package_name text,
  payment_method text,
  account_number text,
  account_name text,
  user_email text,
  user_name text,
  amount numeric,
  status text not null default 'pending'
    check (status in ('pending','completed','cancelled','underpaid')),
  sepay_id text,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  legacy_id text unique
);
create index if not exists transactions_order_status_idx
  on public.transactions (order_code, status, created_at desc);
create index if not exists transactions_user_package_idx
  on public.transactions (user_id, package_id, status, created_at desc);
create index if not exists transactions_status_idx
  on public.transactions (status, created_at);
drop trigger if exists transactions_set_updated_at on public.transactions;
create trigger transactions_set_updated_at
  before update on public.transactions
  for each row execute function public.set_updated_at();

-- ---------- outfit_generation_jobs ----------
create table if not exists public.outfit_generation_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued','processing','completed','failed')),
  phase text,
  progress integer not null default 0,
  message text,
  outfit_ids uuid[] not null default '{}',
  count integer not null default 0,
  error_code text,
  user_text text,
  context_fallback boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  legacy_id text unique
);
create index if not exists outfit_jobs_user_created_idx
  on public.outfit_generation_jobs (user_id, created_at desc);
drop trigger if exists outfit_jobs_set_updated_at on public.outfit_generation_jobs;
create trigger outfit_jobs_set_updated_at
  before update on public.outfit_generation_jobs
  for each row execute function public.set_updated_at();

-- ---------- rate_limits / generation_locks / havy_quota ----------
-- Gộp 3 nhóm dữ liệu thành 3 bảng nhỏ, cùng shape.
-- expires_at để cron dọn.
create table if not exists public.rate_limits (
  id text primary key,              -- vd: 'generateOutfits:<uid>:2026-11-29'
  user_id uuid references auth.users(id) on delete cascade,
  count integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rate_limits_expires_idx on public.rate_limits (expires_at);

create table if not exists public.generation_locks (
  id text primary key,              -- vd: 'generate:<uid>'
  user_id uuid references auth.users(id) on delete cascade,
  job_id uuid,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists generation_locks_expires_idx on public.generation_locks (expires_at);

create table if not exists public.havy_quota (
  user_id uuid not null references auth.users(id) on delete cascade,
  date_key text not null,           -- '2026-11-29'
  count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, date_key)
);

-- ---------- pending_uploads (ảnh upload xong mà chưa lưu doc) ----------
create table if not exists public.pending_uploads (
  id text primary key,              -- publicId Cloudinary, hoặc storage path
  user_id uuid not null references auth.users(id) on delete cascade,
  public_id text,
  image_url text,
  uploaded_at timestamptz not null default now(),
  expires_at timestamptz
);
create index if not exists pending_uploads_expires_idx on public.pending_uploads (expires_at);

-- ---------- feedbacks / feedback_attempts / export_attempts ----------
create table if not exists public.feedbacks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message text,
  rating integer,
  created_at timestamptz not null default now(),
  legacy_id text unique
);

create table if not exists public.feedback_attempts (
  id text primary key,              -- ip hoặc uid
  count integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.export_attempts (
  id text primary key,              -- uid
  count integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- gift codes / processed webhooks / misc server-only ----------
create table if not exists public.gift_code_attempts (
  id text primary key,
  count integer not null default 0,
  last_attempt timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.gift_code_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  used_at timestamptz not null default now(),
  unique (user_id, code)
);

create table if not exists public.processed_webhooks (
  id text primary key,              -- SePay event id
  payload jsonb,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.bonus_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text,
  amount integer,
  created_at timestamptz not null default now()
);

create table if not exists public.affiliate_clicks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  target text,
  created_at timestamptz not null default now()
);

create table if not exists public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- styleHistory: thay subcollection users/{uid}/styleHistory/{month}
create table if not exists public.style_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  month text not null,              -- '2026-11'
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, month)
);

-- ============================================================
-- Bổ sung 2026-11-29 (fix sau khi migrate xong 36 functions):
-- các cột mà code đã migrate ghi nhưng schema gốc chưa có.
-- Chạy được cả trên DB mới lẫn DB đã chạy 01_schema.sql trước đó
-- (ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS).
-- ============================================================
alter table public.profiles add column if not exists style_preferences jsonb;
alter table public.transactions add column if not exists amount_paid numeric;
alter table public.transactions add column if not exists last_webhook_at timestamptz;
alter table public.transactions add column if not exists completed_at timestamptz;
alter table public.outfits add column if not exists item_images text[];
alter table public.outfits add column if not exists generation_job_id uuid;
alter table public.outfits add column if not exists version_number integer not null default 1;
alter table public.outfits add column if not exists parent_outfit_id uuid references public.outfits(id) on delete set null;
alter table public.outfit_generation_jobs add column if not exists is_premium boolean not null default false;
alter table public.outfit_generation_jobs add column if not exists quota_used integer not null default 0;
alter table public.outfit_generation_jobs add column if not exists started_at timestamptz;
alter table public.outfit_generation_jobs add column if not exists completed_at timestamptz;
alter table public.outfit_generation_jobs add column if not exists failed_at timestamptz;
alter table public.clothing_items add column if not exists occasion_tags text[];
alter table public.clothing_items add column if not exists season_suggestion text;
alter table public.clothing_items add column if not exists cleaned_at timestamptz;
alter table public.feedbacks add column if not exists type text;
alter table public.feedbacks add column if not exists email text;
alter table public.feedbacks add column if not exists content text;
alter table public.affiliate_clicks add column if not exists market text;
alter table public.affiliate_clicks add column if not exists category text;
alter table public.affiliate_clicks add column if not exists keyword text;
alter table public.affiliate_clicks add column if not exists source text;
alter table public.affiliate_clicks add column if not exists payload jsonb;

create table if not exists public.export_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  format text,
  status text not null default 'completed',
  created_at timestamptz not null default now(),
  legacy_id text unique
);

-- Mở rộng status transactions: thêm 'failed' và 'expired'.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.transactions'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%status%'
  loop
    execute 'alter table public.transactions drop constraint ' || quote_ident(c.conname);
  end loop;
  alter table public.transactions
    add constraint transactions_status_check
    check (status in ('pending','completed','cancelled','underpaid','failed','expired'));
end $$;
