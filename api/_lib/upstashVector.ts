// upstashVector.ts — client Upstash Vector (gói free) bằng SDK chính thức
// @upstash/vector. Thay thế api/_lib/weaviate.ts (xem archive/weaviate/).
// Lý do đổi (29/11/2026): Upstash có integration Vercel tự chèn env,
// serverless qua HTTP, không bị tạm dừng sau 7 ngày không dùng như
// Weaviate Cloud free. Dữ liệu gốc vẫn nằm ở Supabase; Upstash chỉ giữ
// vector + metadata để tìm ngữ nghĩa, tái tạo được từ Supabase bằng
// script api/backfillUpstash.ts.
//
// Env (integration Vercel của Upstash tự chèn khi cài từ Marketplace):
//   UPSTASH_VECTOR_REST_URL=https://<id>.upstash.io
//   UPSTASH_VECTOR_REST_TOKEN=<token>
// Chưa có env → mọi hàm search/upsert throw lỗi rõ ràng để caller rơi về
// fallback (xem havySuggestOutfit.ts, backfillUpstash.ts).
//
// Index phải được tạo TRƯỚC trong Upstash console (hoặc khi cài integration):
//   - dimension: 768 (khớp Gemini text-embedding-004)
//   - similarity: cosine (mặc định)
// SDK không tự tạo index; ensureIndex() chỉ kiểm tra dimension và báo lỗi rõ
// nếu index chưa tồn tại hoặc sai số chiều.

import { Index } from '@upstash/vector';

export const UPSTASH_INDEX_DIMS = 768
export const EMBEDDING_MODEL = 'text-embedding-004'
export const EMBEDDING_DIMS = 768
const EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:batchEmbedContents`

let indexClient: any = null
let indexChecked = false

// Test-only: thay client thật bằng mock, và reset cache giữa các test.
export function _setVectorClientForTests(client: any): void {
  indexClient = client
  indexChecked = false
}
export function _resetVectorClientForTests(): void {
  indexClient = null
  indexChecked = false
}

function getVectorIndex(): any {
  if (indexClient) return indexClient
  const url = process.env.UPSTASH_VECTOR_REST_URL || ''
  const token = process.env.UPSTASH_VECTOR_REST_TOKEN || ''
  if (!url || !token) throw new Error('Thiếu UPSTASH_VECTOR_REST_URL hoặc UPSTASH_VECTOR_REST_TOKEN')
  indexClient = new Index({ url, token })
  return indexClient
}

export async function ensureIndex(): Promise<void> {
  if (indexChecked) return
  const index = getVectorIndex()
  let info: any
  try {
    info = await index.info()
  } catch (e: any) {
    throw new Error('Index Upstash Vector chưa được tạo hoặc không tới được — tạo index 768 chiều trong Upstash console (hoặc cài integration Upstash Vector từ Vercel Marketplace) rồi thử lại.')
  }
  if (info?.dimension !== UPSTASH_INDEX_DIMS) {
    throw new Error(`Index Upstash sai số chiều: đang là ${info?.dimension}, cần ${UPSTASH_INDEX_DIMS} (Gemini text-embedding-004). Tạo lại index 768 chiều.`)
  }
  indexChecked = true
}

// 1 retry cho lỗi mạng / 5xx. Lỗi 4xx (sai token, sai filter) không retry.
async function withVectorRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: any = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fn()
    } catch (e: any) {
      lastError = e
      const status = e?.status || e?.response?.status
      if (status && status >= 400 && status < 500) throw e
    }
  }
  throw lastError || new Error('Upstash Vector request thất bại')
}

export async function upsertItem(input: {
  id: string
  userId: string
  kind: 'clothing' | 'outfit' | 'post'
  text: string
  category?: string | null
  occasion?: string | null
  color?: string | null
  vector: number[]
}): Promise<void> {
  if (!Array.isArray(input.vector) || input.vector.length !== EMBEDDING_DIMS) {
    throw new Error(`Vector phải có ${EMBEDDING_DIMS} chiều`)
  }
  await ensureIndex()
  const index = getVectorIndex()
  await withVectorRetry(() => index.upsert({
    id: String(input.id),
    vector: input.vector,
    metadata: {
      itemId: String(input.id),
      userId: String(input.userId || ''),
      kind: input.kind,
      text: String(input.text || ''),
      category: String(input.category || ''),
      occasion: String(input.occasion || ''),
      color: String(input.color || ''),
    },
  }))
}

export async function deleteItem(id: string): Promise<void> {
  const index = getVectorIndex()
  await withVectorRetry(() => index.delete(String(id)))
}

export interface UpstashHit {
  id: string
  itemId: string
  userId: string
  kind: string
  text: string
  category: string
  occasion: string
  color: string
  score: number
}

function escapeFilterValue(value: string): string {
  return String(value).replace(/'/g, "''")
}

export async function searchSimilar(input: {
  vector: number[]
  limit?: number
  filterUserId?: string | null
  kind?: string | null
}): Promise<UpstashHit[]> {
  if (!Array.isArray(input.vector) || input.vector.length !== EMBEDDING_DIMS) {
    throw new Error(`Vector phải có ${EMBEDDING_DIMS} chiều`)
  }
  const limit = Math.max(1, Math.min(input.limit || 12, 50))
  const filters: string[] = []
  if (input.filterUserId) filters.push(`userId = '${escapeFilterValue(input.filterUserId)}'`)
  if (input.kind) filters.push(`kind = '${escapeFilterValue(input.kind)}'`)
  await ensureIndex()
  const index = getVectorIndex()
  const rows: any[] = await withVectorRetry(() => index.query({
    vector: input.vector,
    topK: limit,
    ...(filters.length > 0 ? { filter: filters.join(' AND ') } : {}),
    includeMetadata: true,
  }))
  return (rows || []).map((r: any) => {
    const m = r?.metadata || {}
    return {
      id: String(r?.id ?? m.itemId ?? ''),
      itemId: String(m.itemId ?? r?.id ?? ''),
      userId: String(m.userId ?? ''),
      kind: String(m.kind ?? ''),
      text: String(m.text ?? ''),
      category: String(m.category ?? ''),
      occasion: String(m.occasion ?? ''),
      color: String(m.color ?? ''),
      score: typeof r?.score === 'number' ? Math.max(0, Math.min(1, r.score)) : 0,
    }
  })
}

// ---------- Embedding bằng Gemini text-embedding-004 ----------
// geminiService.ts không có hàm embed (chỉ có chat/vision) nên embedTexts
// được chuyển từ module RAG cũ sang đây, giữ nguyên endpoint + format.

export async function embedTexts(input: {
  apiKey: string
  texts: string[]
  fetchImpl?: any
  timeoutMs?: number
}): Promise<number[][]> {
  const { apiKey, texts } = input
  const fetchImpl = input.fetchImpl || fetch
  const timeoutMs = input.timeoutMs || 15_000
  if (!apiKey) throw new Error('Thiếu GEMINI_API_KEY để tạo embedding')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(
      `${EMBED_URL}?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: texts.map((t: string) => ({ model: `models/${EMBEDDING_MODEL}`, content: { parts: [{ text: t }] } })),
        }),
        signal: controller.signal,
      }
    )
    const payload: any = await res.json().catch(() => ({}))
    if (!res.ok) {
      const err: any = new Error(payload?.error?.message || `Embedding HTTP ${res.status}`)
      err.status = res.status
      throw err
    }
    const embeddings = (payload.embeddings || []).map((e: any) => e.values || [])
    if (embeddings.length !== texts.length) throw new Error('Embedding trả về thiếu vector')
    return embeddings
  } finally {
    clearTimeout(timer)
  }
}

// Text đưa vào embedding: gom mọi thuộc tính đã phân tích của món đồ.
// (Không đưa image_url / id vào — embedding chỉ cần ngữ nghĩa thời trang.)
export function buildEmbeddingText(item: any): string {
  const meta = item.enhanced_metadata || item.enhancedMetadata || {}
  const color = typeof item.color === 'object' ? item.color?.primary : item.color
  const parts = [
    item.type, item.custom_type, item.display_name,
    item.category, color,
    item.pattern, item.material, item.fit,
    meta.silhouette, meta.fabric_weight,
    ...(Array.isArray(meta.style_tags) ? meta.style_tags : []),
    ...(Array.isArray(item.season_suggestion) ? item.season_suggestion : [item.season]),
    ...(Array.isArray(item.occasion_tags) ? item.occasion_tags : [item.occasion]),
    meta.care_notes,
  ].filter(Boolean).map((p: any) => String(p).trim()).filter(Boolean)
  return parts.join(', ')
}

// Embed 1 món rồi upsert vào Upstash Vector. Best-effort: lỗi thì throw để
// caller tự quyết (backfill nuốt lỗi từng món; enhance nuốt toàn bộ).
export async function embedAndUpsertItem(input: {
  apiKey: string
  item: any
  kind?: 'clothing' | 'outfit' | 'post'
  fetchImpl?: any
}): Promise<{ ok: boolean; dims?: number; reason?: string }> {
  const text = buildEmbeddingText(input.item)
  if (!text) return { ok: false, reason: 'empty_text' }
  const [vec] = await embedTexts({ apiKey: input.apiKey, texts: [text], fetchImpl: input.fetchImpl })
  await upsertItem({
    id: input.item.id,
    userId: input.item.user_id || input.item.userId || '',
    kind: input.kind || 'clothing',
    text,
    category: input.item.category || null,
    occasion: input.item.occasion || null,
    color: typeof input.item.color === 'object' ? input.item.color?.primary || null : input.item.color || null,
    vector: vec,
  })
  return { ok: true, dims: vec.length }
}
