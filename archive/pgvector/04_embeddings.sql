-- ============================================================
-- Lama Stylers — Supabase migration, file 04: EMBEDDINGS (RAG hybrid)
-- Nâng cấp 29/11/2026 (Vercel/Supabase). Chạy trong Supabase Dashboard
-- → SQL Editor, SAU 01_schema.sql (cần bảng clothing_items).
-- Postgres 15. Không cần thẻ. Free: pgvector có sẵn trên Supabase
-- (enable trong Database → Extensions → vector).
--
-- Mục đích: lưu vector embedding của từng món đồ (Gemini
-- text-embedding-004, 768 chiều) để Hạ Vy tìm đồ bằng NGỮ NGHĨA thay vì
-- chỉ khớp từ khóa (xem netlify/functions/lib/semanticRag.js).
-- Món chưa có embedding (NULL) vẫn chạy được: server rơi về fallback
-- từ khóa, không bao giờ trả rỗng chỉ vì thiếu vector.
--
-- Chi phí: 100 user × ~50 món × 768 số float ≈ 15MB — không đáng kể
-- so với hạn mức DB free 500MB. Embed 1 món ≈ 1 request Gemini free.
-- ============================================================

create extension if not exists vector;

-- Cột vector cho món đồ. NULL = chưa embed (đồ cũ / embed lỗi) → fallback từ khóa.
alter table public.clothing_items
  add column if not exists embedding vector(768);

-- Index ANN để tìm gần đúng nhanh khi tủ lớn. ivfflat cần ANALYZE sau khi
-- có dữ liệu; với tủ nhỏ (< vài trăm món) Postgres vẫn dùng seq scan,
-- index chỉ phát huy khi user có hàng nghìn món — tạo sẵn không hại gì.
-- LƯU Ý: tạo index ivfflat trên bảng RỖNG hoặc ít row sẽ cảnh báo nhưng
-- vẫn tạo được; chạy ANALYZE sau backfill để planner dùng index.
create index if not exists clothing_items_embedding_idx
  on public.clothing_items using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

-- RPC tìm món giống nhất cho 1 user. SECURITY DEFINER để function đọc được
-- bảng qua RLS (policy clothing_items đã giới hạn theo auth.uid()), nhưng
-- BÊN TRONG vẫn ép p_user_id = auth.uid() để không ai query được tủ người khác.
-- Filters: category / occasion / season (NULL = không lọc).
-- Trả tối đa p_match_count món, kèm similarity (1 = giống hệt).
create or replace function public.match_items(
  p_user_id uuid,
  p_query_embedding vector(768),
  p_match_count int default 12,
  p_category text default null,
  p_occasion text default null,
  p_season text default null
)
returns table (
  id uuid,
  type text,
  category text,
  display_name text,
  custom_type text,
  color text,
  season text,
  occasion text,
  image_url text,
  enhanced_metadata jsonb,
  measurements jsonb,
  created_at timestamptz,
  similarity float
)
language sql
security definer
set search_path = public
as $$
  select
    c.id, c.type, c.category, c.display_name, c.custom_type, c.color,
    c.season, c.occasion, c.image_url, c.enhanced_metadata, c.measurements,
    c.created_at,
    1 - (c.embedding <=> p_query_embedding) as similarity
  from public.clothing_items c
  where c.user_id = p_user_id
    and c.user_id = auth.uid()
    and c.deleted_at is null
    and c.embedding is not null
    and (p_category is null or c.category = p_category)
    and (p_occasion is null or c.occasion = p_occasion)
    and (p_season is null or c.season = p_season)
  order by c.embedding <=> p_query_embedding
  limit least(greatest(p_match_count, 1), 50);
$$;

-- Cho phép role authenticated gọi RPC (RLS của bảng vẫn áp qua auth.uid() bên trong).
grant execute on function public.match_items(uuid, vector, int, text, text, text) to authenticated;

-- Sau khi chạy file này + backfill lần đầu, chạy thêm:
--   analyze public.clothing_items;
-- để planner dùng index ivfflat.
