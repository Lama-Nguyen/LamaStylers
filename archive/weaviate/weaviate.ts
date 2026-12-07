// weaviate.ts — client Weaviate Cloud (free) bằng fetch thuần, KHÔNG thêm
// dependency mới. Thay thế hệ vector cũ trong Postgres:
// vector embedding của món đồ / outfit / bài cộng đồng được lưu ở Weaviate,
// Postgres chỉ giữ dữ liệu gốc.
//
// Env:
//   WEAVIATE_URL=https://<cluster>.weaviate.cloud  (không có / ở cuối)
//   WEAVIATE_API_KEY=<api key Weaviate Cloud>
// Chưa có env → mọi hàm search/upsert throw lỗi rõ ràng để caller rơi về
// fallback (xem havySuggestOutfit.ts, backfillWeaviate.ts).

import * as crypto from 'node:crypto';

export const WEAVIATE_COLLECTION = 'LamaStylersItem'
export const EMBEDDING_MODEL = 'text-embedding-004'
export const EMBEDDING_DIMS = 768
const EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:batchEmbedContents`
const TIMEOUT_MS = 8000

function weaviateConfig(): { url: string; apiKey: string } {
  const url = (process.env.WEAVIATE_URL || '').replace(/\/$/, '')
  const apiKey = process.env.WEAVIATE_API_KEY || ''
  if (!url || !apiKey) throw new Error('Thiếu WEAVIATE_URL hoặc WEAVIATE_API_KEY')
  return { url, apiKey }
}

async function fetchWithTimeout(url: string, init: any, timeoutMs: number): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

// 1 retry cho lỗi mạng / timeout / 5xx. Lỗi 4xx (sai key, sai schema) không retry.
async function weaviateFetch(path: string, opts: any = {}): Promise<any> {
  const { url, apiKey } = weaviateConfig()
  const timeoutMs = opts.timeoutMs || TIMEOUT_MS
  let lastError: any = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(`${url}${path}`, {
        method: opts.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(opts.headers || {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }, timeoutMs)
      const payload: any = await res.json().catch(() => ({}))
      if (!res.ok) {
        const err: any = new Error(payload?.error?.[0]?.message || payload?.message || `Weaviate HTTP ${res.status}`)
        err.status = res.status
        // 4xx: lỗi cấu hình, retry cũng vô ích.
        if (res.status >= 400 && res.status < 500) throw err
        lastError = err
        continue
      }
      return payload
    } catch (e: any) {
      lastError = e
      if (e?.status && e.status >= 400 && e.status < 500) throw e
      // timeout / lỗi mạng / 5xx: thử lại 1 lần.
    }
  }
  throw lastError || new Error('Weaviate request thất bại')
}

export async function ensureCollection(): Promise<void> {
  const { url, apiKey } = weaviateConfig()
  const res = await fetchWithTimeout(
    `${url}/v1/schema/${WEAVIATE_COLLECTION}`,
    { headers: { Authorization: `Bearer ${apiKey}` } },
    TIMEOUT_MS
  )
  if (res.ok) return
  if (res.status !== 404) {
    const payload: any = await res.json().catch(() => ({}))
    throw new Error(payload?.error?.[0]?.message || `Weaviate schema HTTP ${res.status}`)
  }
  await weaviateFetch('/v1/schema', {
    method: 'POST',
    body: {
      class: WEAVIATE_COLLECTION,
      vectorizer: 'none',
      properties: [
        { name: 'itemId', dataType: ['text'] },
        { name: 'userId', dataType: ['text'] },
        { name: 'kind', dataType: ['text'] },
        { name: 'text', dataType: ['text'] },
        { name: 'category', dataType: ['text'] },
        { name: 'occasion', dataType: ['text'] },
        { name: 'color', dataType: ['text'] },
      ],
    },
  })
}

// Weaviate yêu cầu id dạng UUID. Id Supabase đã là UUID; id khác thì
// băm md5 rồi định dạng lại thành UUID (ổn định, không va chạm thực tế).
export function toWeaviateId(id: string): string {
  const raw = String(id || '')
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return raw
  const hex = crypto.createHash('md5').update(raw).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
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
  await ensureCollection()
  await weaviateFetch(`/v1/objects/${WEAVIATE_COLLECTION}/${toWeaviateId(input.id)}`, {
    method: 'PUT',
    body: {
      class: WEAVIATE_COLLECTION,
      properties: {
        itemId: String(input.id),
        userId: String(input.userId || ''),
        kind: input.kind,
        text: String(input.text || ''),
        category: String(input.category || ''),
        occasion: String(input.occasion || ''),
        color: String(input.color || ''),
      },
      vector: input.vector,
    },
  })
}

export async function deleteItem(id: string): Promise<void> {
  await weaviateFetch(`/v1/objects/${WEAVIATE_COLLECTION}/${toWeaviateId(id)}`, { method: 'DELETE' })
}

export interface WeaviateHit {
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

export async function searchSimilar(input: {
  vector: number[]
  limit?: number
  filterUserId?: string | null
  kind?: string | null
}): Promise<WeaviateHit[]> {
  if (!Array.isArray(input.vector) || input.vector.length !== EMBEDDING_DIMS) {
    throw new Error(`Vector phải có ${EMBEDDING_DIMS} chiều`)
  }
  const limit = Math.max(1, Math.min(input.limit || 12, 50))
  const operands: any[] = []
  if (input.filterUserId) {
    operands.push({ path: ['userId'], operator: 'Equal', valueText: input.filterUserId })
  }
  if (input.kind) {
    operands.push({ path: ['kind'], operator: 'Equal', valueText: input.kind })
  }
  const args: string[] = [`nearVector: { vector: [${input.vector.join(',')}] }`]
  if (operands.length > 0) {
    args.push(`where: { operator: And, operands: [${operands.map((o: any) => JSON.stringify(o).replace(/"([^"]+)":/g, '$1:')).join(', ')}] }`)
  }
  args.push(`limit: ${limit}`)
  const query = `{ Get { ${WEAVIATE_COLLECTION}(${args.join(', ')}) { itemId userId kind text category occasion color _additional { id distance } } } }`
  const payload = await weaviateFetch('/v1/graphql', { method: 'POST', body: { query } })
  const rows = payload?.data?.Get?.[WEAVIATE_COLLECTION] || []
  return rows.map((r: any) => ({
    id: r?._additional?.id || r.itemId,
    itemId: r.itemId,
    userId: r.userId,
    kind: r.kind,
    text: r.text,
    category: r.category,
    occasion: r.occasion,
    color: r.color,
    score: typeof r?._additional?.distance === 'number'
      ? Math.max(0, Math.min(1, 1 - r._additional.distance))
      : 0,
  }))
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

// Embed 1 món rồi upsert vào Weaviate. Best-effort: lỗi thì throw để caller
// tự quyết (backfill nuốt lỗi từng món; enhance nuốt toàn bộ).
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
