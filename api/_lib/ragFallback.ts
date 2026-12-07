// ragFallback.ts — fallback truy xuất tủ đồ KHÔNG cần vector.
// Dùng khi Upstash Vector lỗi / timeout / chưa cấu hình env: đọc trực tiếp
// clothing_items của user từ Supabase (tối đa 200 món), lọc cứng theo
// category/occasion/season suy ra từ câu hỏi rồi chấm điểm từ khóa kiểu
// ragService cũ. KHÔNG bao giờ trả rỗng chỉ vì thiếu embedding.
// Logic này trước đây nằm trong module RAG cũ (đã xóa cùng hệ vector Postgres).

const TOP_K = 12
const MAX_ITEMS_LOADED = 200
const MIN_FILTERED_ITEMS = 3

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  dresses: ['đầm', 'dam', 'váy', 'vay', 'dress', 'skirt'],
  outerwear: ['áo khoác', 'ao khoac', 'khoác', 'khoac', 'jacket', 'coat', 'blazer', 'trench', 'parka'],
  tops: ['áo thun', 'ao thun', 'sơ mi', 'so mi', 'hoodie', 'áo len', 'ao len', 'áo', 'shirt'],
  pants: ['quần', 'quan', 'jeans', 'jogger', 'short'],
  footwear: ['giày', 'giay', 'dép', 'dep', 'sneaker', 'boot', 'sandal'],
  accessories: ['túi', 'tui', 'balo', 'thắt lưng', 'that lung', 'đồng hồ', 'dong ho', 'kính', 'kinh', 'khăn', 'khan'],
  headwear: ['mũ', 'mu', 'nón', 'non', 'cap', 'beanie'],
}
const OCCASION_KEYWORDS: Record<string, string[]> = {
  'Công sở': ['đi làm', 'công sở', 'cong so', 'văn phòng', 'van phong', 'họp', 'meeting', 'office'],
  'Dạo phố': ['đi chơi', 'dạo phố', 'dao pho', 'cà phê', 'ca phe', 'gặp bạn', 'gap ban', 'shopping', 'casual'],
  'Tiệc tối': ['tiệc', 'tiec', 'party', 'dự tiệc', 'du tiec', 'đám cưới', 'dam cuoi', 'sinh nhật', 'sinh nhat', 'sự kiện', 'su kien'],
  'Thể thao': ['thể thao', 'the thao', 'gym', 'chạy bộ', 'chay bo', 'yoga', 'sport'],
  'Ở nhà': ['ở nhà', 'o nha', 'mặc nhà', 'mac nha', 'nghỉ', 'nghi'],
  'Đi biển': ['đi biển', 'di bien', 'biển', 'bien', 'beach'],
}
const SEASON_KEYWORDS: Record<string, string[]> = {
  'Hè': ['hè', 'he', 'mùa hè', 'mua he', 'nóng', 'nong', 'nắng', 'nang'],
  'Đông': ['đông', 'dong', 'mùa đông', 'mua dong', 'lạnh', 'lanh', 'rét', 'ret'],
  'Xuân': ['xuân', 'xuan', 'mùa xuân', 'mua xuan', 'tết', 'tet'],
  'Thu': ['thu', 'mùa thu', 'mua thu', 'se lạnh', 'se lanh'],
}

function normalizeText(s: any): string {
  return String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd')
}

function keywordMatches(q: string, kw: string): boolean {
  const k = normalizeText(kw)
  if (!k) return false
  if (k.length <= 3) return new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q)
  return q.includes(k)
}

export function parseQueryFilters(query: string): any {
  const q = normalizeText(query)
  const filters: any = {}
  for (const [cat, kws] of Object.entries(CATEGORY_KEYWORDS)) {
    if (kws.some((k: string) => keywordMatches(q, k))) { filters.category = cat; break }
  }
  for (const [occ, kws] of Object.entries(OCCASION_KEYWORDS)) {
    if (kws.some((k: string) => keywordMatches(q, k))) { filters.occasion = occ; break }
  }
  for (const [season, kws] of Object.entries(SEASON_KEYWORDS)) {
    if (kws.some((k: string) => keywordMatches(q, k))) { filters.season = season; break }
  }
  const negatives: string[] = []
  const negRe = /(?:khong|ko|chang|tranh|bo)\s+(\w+)/gi
  let m: any
  while ((m = negRe.exec(q))) negatives.push(m[1])
  if (negatives.length) filters.excludeKeywords = negatives
  return filters
}

function itemMatchesFilters(item: any, filters: any): boolean {
  if (!filters || Object.keys(filters).length === 0) return true
  const cat = (item.category || '').toLowerCase()
  if (filters.category && cat !== filters.category) return false
  if (filters.occasion) {
    const occ = String(item.occasion || '').toLowerCase()
    const tags = (item.occasion_tags || []).join(' ').toLowerCase()
    if (occ !== filters.occasion.toLowerCase() && !tags.includes(filters.occasion.toLowerCase())) return false
  }
  if (filters.season) {
    const season = String(item.season || '').toLowerCase()
    const sugg = (item.season_suggestion || []).join(' ').toLowerCase()
    if (season !== filters.season.toLowerCase() && !sugg.includes(filters.season.toLowerCase())) return false
  }
  if (filters.excludeKeywords?.length) {
    const hay = [item.type, item.custom_type, item.color, item.pattern, item.material]
      .filter(Boolean).join(' ').toLowerCase()
    if (filters.excludeKeywords.some((k: string) => hay.includes(k))) return false
  }
  return true
}

function versatilityOf(item: any): number {
  const meta = item.enhanced_metadata || item.enhancedMetadata || {}
  const v = Number(meta.versatility_score)
  return Number.isFinite(v) ? Math.min(10, Math.max(0, v)) : 5
}

function freshnessOf(item: any): number {
  if (!item.created_at && !item.createdAt) return 0
  const days = (Date.now() - new Date(item.created_at || item.createdAt).getTime()) / 86400000
  if (!Number.isFinite(days) || days < 0) return 0
  return Math.max(0, 2 - days / 30)
}

function keywordScore(item: any, queryLower: string, queryWords: string[]): number {
  const colorStr = typeof item.color === 'object' ? (item.color?.primary || '') : (item.color || '')
  const fields = [item.type, item.name, colorStr, item.pattern, item.material, item.fit, item.notes,
    item.season, item.occasion, ...(Array.isArray(item.tags) ? item.tags : [])]
    .filter(Boolean).map((f: any) => String(f).toLowerCase())
  const text = fields.join(' ')
  let score = 0
  for (const w of queryWords) {
    if (w.length < 2) continue
    const hits = text.match(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []
    if (hits.length) score += Math.log(hits.length + 1) * 2
  }
  if (queryWords.some((w: string) => (item.type || '').toLowerCase().includes(w))) score += 10
  return score
}

function rankItems(items: any[], baseScores: Map<string, number>): any[] {
  return [...items]
    .map((item: any) => ({
      item,
      score: baseScores.get(item.id) ?? 0,
      tie: versatilityOf(item) * 0.5 + freshnessOf(item),
    }))
    .sort((a: any, b: any) => (b.score - a.score) || (b.tie - a.tie))
    .map(({ item, score }: any) => ({ item, score }))
}

// Fallback bắt buộc cho Hạ Vy: đọc tủ đồ trực tiếp từ Supabase, lọc cứng
// + chấm điểm từ khóa. Trả { items, method, total, filters }.
export async function loadWardrobeFallback(input: {
  supabase: any
  uid: string
  query: string
  topK?: number
}): Promise<{ items: any[]; method: string; total: number; filters: any }> {
  const topK = input.topK || TOP_K
  const { data: rows, error } = await input.supabase
    .from('clothing_items')
    .select('*')
    .eq('user_id', input.uid)
    .is('deleted_at', null)
    .limit(MAX_ITEMS_LOADED)
  if (error) throw error
  const allItems = rows || []
  const total = allItems.length
  if (!total) return { items: [], method: 'filters-only', total: 0, filters: {} }
  const filters = parseQueryFilters(input.query)
  let pool = allItems
  const filtered = allItems.filter((i: any) => itemMatchesFilters(i, filters))
  if (Object.keys(filters).length > 0 && filtered.length >= MIN_FILTERED_ITEMS) pool = filtered
  const queryText = String(input.query || '').trim()
  const queryWords = queryText.toLowerCase().split(/[\s,./!?]+/).filter((w: string) => w.length > 1)
  if (!queryText) {
    return { items: pool.slice(0, topK), method: 'filters-only', total, filters }
  }
  const scores = new Map<string, number>()
  for (const item of pool) scores.set(item.id, keywordScore(item, queryText.toLowerCase(), queryWords))
  const maxScore = Math.max(0, ...scores.values())
  const ranked = maxScore <= 0
    ? pool.slice(0, topK).map((item: any) => ({ item, score: 0 }))
    : rankItems(pool, scores).slice(0, topK)
  return { items: ranked.map((r: any) => r.item), method: 'keyword-fallback', total, filters }
}

// Serialize giống ragService.serializeForPrompt để prompt Hạ Vy không đổi format.
// Chấp nhận cả hit Upstash Vector (chỉ có text) và row Supabase đầy đủ.
export function serializeItemsForPrompt(items: any[], total: number = 0): string {
  if (!items?.length) return 'TỦ ĐỒ THẬT CỦA ANH/CHỊ: (chưa có món nào — tủ đồ đang trống)'
  const colorStr = (item: any): string => {
    const c = item.color
    return typeof c === 'object' ? (c?.primary || '') : (c || '')
  }
  const lines = items.map((item: any) => {
    // Hit Upstash Vector: chỉ có text (mô tả đã gom thuộc tính) — dùng trực tiếp.
    if (item.text && !item.type && !item.display_name && !item.name) {
      return `- ${item.text}${item.category ? ` (${item.category})` : ''}`
    }
    const meta = item.enhanced_metadata || item.enhancedMetadata || {}
    const parts: string[] = []
    if (item.id) parts.push(`ID: ${item.id}`)
    if (item.display_name || item.name) parts.push(`Tên: ${item.display_name || item.name}`)
    parts.push(`Loại: ${item.type || '?'}`)
    const col = colorStr(item)
    if (col && col !== 'Khác') parts.push(`màu ${col}`)
    if (item.pattern && item.pattern !== 'Trơn') parts.push(`họa tiết ${item.pattern}`)
    if (item.material) parts.push(`chất liệu ${item.material}`)
    if (item.fit) parts.push(`form ${item.fit}`)
    if (meta.silhouette) parts.push(`dáng ${meta.silhouette}`)
    if (Array.isArray(meta.style_tags) && meta.style_tags.length) parts.push(`phong cách ${meta.style_tags.join(', ')}`)
    if (item.occasion && item.occasion !== 'Bất kỳ') parts.push(`dịp ${item.occasion}`)
    if (item.season && item.season !== 'Bất kỳ') parts.push(`mùa ${item.season}`)
    return `- ${parts.join(', ')}`
  })
  const header = total > items.length
    ? `TỦ ĐỒ CỦA ANH/CHỊ (hiển thị ${items.length}/${total} món liên quan nhất):`
    : `TỦ ĐỒ CỦA ANH/CHỊ (${items.length} món):`
  return `${header}\n${lines.join('\n')}`
}
