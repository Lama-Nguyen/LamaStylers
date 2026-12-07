-- ============================================================
-- Lama Stylers — Supabase migration, file 02: RLS POLICIES
-- Chạy SAU 01_schema.sql.
-- Nguyên tắc: client chỉ đọc/ghi dữ liệu của chính mình.
-- Server (Vercel Functions, service_role key) bypass RLS.
-- Nguyên tắc giữ từ bản cũ: credits/isPremium chỉ server được đổi,
-- rate_limits / jobs / locks chỉ server được đọc/ghi,
-- outfit_feedback chỉ server được ghi, client chỉ được đọc.
-- ============================================================

-- Bật RLS cho mọi bảng user-owned.
alter table public.profiles enable row level security;
alter table public.clothing_items enable row level security;
alter table public.outfits enable row level security;
alter table public.favorites enable row level security;
alter table public.outfit_feedback enable row level security;
alter table public.notifications enable row level security;
alter table public.transactions enable row level security;
alter table public.outfit_generation_jobs enable row level security;
alter table public.rate_limits enable row level security;
alter table public.generation_locks enable row level security;
alter table public.havy_quota enable row level security;
alter table public.pending_uploads enable row level security;
alter table public.feedbacks enable row level security;
alter table public.feedback_attempts enable row level security;
alter table public.export_attempts enable row level security;
alter table public.gift_code_attempts enable row level security;
alter table public.gift_code_usage enable row level security;
alter table public.processed_webhooks enable row level security;
alter table public.bonus_grants enable row level security;
alter table public.affiliate_clicks enable row level security;
alter table public.deletion_requests enable row level security;
alter table public.style_history enable row level security;

-- ---------- profiles ----------
-- Đọc: chỉ chính mình. Ghi: chỉ được đổi field của mình, KHÔNG
-- được đổi credits / isPremium / premium_* / mission_claims.
-- (Ở Postgres dùng trigger/check để chặn;
--  làm bằng 2 cách: (1) policy update chỉ cho phép khi các cột
--  server-owned không đổi — check bằng trigger ở dưới, (2) client
--  code mới chỉ update các field cho phép, xem userService.supabase.js)
create policy "profiles select own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles insert own" on public.profiles
  for insert with check (auth.uid() = id);
create policy "profiles update own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Trigger chặn client đổi field server-owned, kể cả khi policy cho update.
-- service_role bypass RLS nên không bị trigger này chặn? — Trigger vẫn
-- chạy với service_role, vì vậy trigger chỉ chặn khi role là 'authenticated'.
-- Vercel Functions dùng service_role nên vẫn đổi được credits/isPremium.
create or replace function public.block_server_owned_profile_fields()
returns trigger language plpgsql as $$
begin
  if current_setting('request.jwt.claims', true) is not null
     and (auth.uid() is not null) then
    if new.credits is distinct from old.credits
       or new.is_premium is distinct from old.is_premium
       or new.premium_expiry is distinct from old.premium_expiry
       or new.premium_source is distinct from old.premium_source
       or new.premium_package is distinct from old.premium_package
       or new.premium_activated_at is distinct from old.premium_activated_at
       or new.mission_claims is distinct from old.mission_claims
       or new.last_credit_date is distinct from old.last_credit_date
       or new.first_upload_credited is distinct from old.first_upload_credited then
      raise exception 'server-owned profile fields cannot be changed by client';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_block_server_fields on public.profiles;
create trigger profiles_block_server_fields
  before update on public.profiles
  for each row execute function public.block_server_owned_profile_fields();

-- ---------- clothing_items ----------
create policy "clothing select own" on public.clothing_items
  for select using (auth.uid() = user_id);
create policy "clothing insert own" on public.clothing_items
  for insert with check (auth.uid() = user_id);
create policy "clothing update own" on public.clothing_items
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Hard-delete chặn ở client (delete = false).
-- Xóa thật chỉ qua Vercel Function deleteClothing (service_role).
create policy "clothing delete none" on public.clothing_items
  for delete using (false);

-- ---------- outfits ----------
create policy "outfits select own" on public.outfits
  for select using (auth.uid() = user_id);
create policy "outfits insert own" on public.outfits
  for insert with check (auth.uid() = user_id);
create policy "outfits update own" on public.outfits
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "outfits delete own" on public.outfits
  for delete using (auth.uid() = user_id);

-- ---------- favorites ----------
create policy "favorites select own" on public.favorites
  for select using (auth.uid() = user_id);
create policy "favorites insert own" on public.favorites
  for insert with check (auth.uid() = user_id);
create policy "favorites delete own" on public.favorites
  for delete using (auth.uid() = user_id);
-- update: không cho
create policy "favorites update none" on public.favorites
  for update using (false);

-- ---------- outfit_feedback: client chỉ đọc, server ghi ----------
create policy "feedback select own" on public.outfit_feedback
  for select using (auth.uid() = user_id);
create policy "feedback insert none" on public.outfit_feedback
  for insert with check (false);
create policy "feedback update none" on public.outfit_feedback
  for update using (false);
create policy "feedback delete none" on public.outfit_feedback
  for delete using (false);

-- ---------- notifications ----------
create policy "notifications select own" on public.notifications
  for select using (auth.uid() = user_id);
create policy "notifications insert own" on public.notifications
  for insert with check (auth.uid() = user_id and is_read = false);
create policy "notifications update own read only" on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "notifications delete own" on public.notifications
  for delete using (auth.uid() = user_id);

-- ---------- transactions ----------
create policy "transactions select own" on public.transactions
  for select using (auth.uid() = user_id);
create policy "transactions insert own pending" on public.transactions
  for insert with check (auth.uid() = user_id and status = 'pending');
-- Client chỉ được hủy (pending → cancelled). Server đổi completed/underpaid.
create policy "transactions update own cancel only" on public.transactions
  for update using (auth.uid() = user_id and status = 'pending')
  with check (auth.uid() = user_id and status = 'cancelled');

-- ---------- server-only tables: không policy nào cho client ----------
-- outfit_generation_jobs, rate_limits, generation_locks, havy_quota,
-- pending_uploads (xem dưới), feedback_attempts, export_attempts,
-- gift_code_attempts, processed_webhooks: RLS bật, không tạo policy
-- cho authenticated → client bị chặn hoàn toàn, service_role bypass.
-- Client lấy job qua Vercel Function getOutfitGenerationJob (đã verify uid).

-- ---------- pending_uploads: client được tạo/xóa của mình ----------
create policy "pending select own" on public.pending_uploads
  for select using (auth.uid() = user_id);
create policy "pending insert own" on public.pending_uploads
  for insert with check (auth.uid() = user_id);
create policy "pending delete own" on public.pending_uploads
  for delete using (auth.uid() = user_id);
create policy "pending update none" on public.pending_uploads
  for update using (false);

-- ---------- feedbacks: client chỉ tạo ----------
create policy "feedbacks insert own" on public.feedbacks
  for insert with check (auth.uid() = user_id);
create policy "feedbacks select none" on public.feedbacks
  for select using (false);
create policy "feedbacks update none" on public.feedbacks
  for update using (false);
create policy "feedbacks delete none" on public.feedbacks
  for delete using (false);

-- ---------- gift_code_usage / bonus_grants / affiliate_clicks ----------
-- Client chỉ đọc của mình, ghi qua server.
create policy "gift_usage select own" on public.gift_code_usage
  for select using (auth.uid() = user_id);
create policy "gift_usage insert none" on public.gift_code_usage
  for insert with check (false);
create policy "bonus select own" on public.bonus_grants
  for select using (auth.uid() = user_id);
create policy "bonus insert none" on public.bonus_grants
  for insert with check (false);
create policy "affiliate select own" on public.affiliate_clicks
  for select using (auth.uid() = user_id);
create policy "affiliate insert own" on public.affiliate_clicks
  for insert with check (auth.uid() = user_id or user_id is null);

-- ---------- deletion_requests: client chỉ tạo ----------
create policy "deletion insert own" on public.deletion_requests
  for insert with check (auth.uid() = user_id);
create policy "deletion select none" on public.deletion_requests
  for select using (false);

-- ---------- style_history ----------
create policy "style_history all own" on public.style_history
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
