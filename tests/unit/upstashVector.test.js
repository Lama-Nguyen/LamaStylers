import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock SDK @upstash/vector: Index thật không được gọi (không có project/key
// thật). Mock được hoist nên phải dùng vi.hoisted cho state dùng chung.
const { mockQuery, mockUpsert, mockDelete, mockInfo, MockIndex } = vi.hoisted(() => {
  const mockQuery = vi.fn()
  const mockUpsert = vi.fn()
  const mockDelete = vi.fn()
  const mockInfo = vi.fn()
  const MockIndex = vi.fn(() => ({
    query: mockQuery,
    upsert: mockUpsert,
    delete: mockDelete,
    info: mockInfo,
  }))
  return { mockQuery, mockUpsert, mockDelete, mockInfo, MockIndex }
})

vi.mock('@upstash/vector', () => ({ Index: MockIndex }))

import {
  upsertItem, deleteItem, searchSimilar, embedTexts, embedAndUpsertItem,
  ensureIndex, buildEmbeddingText, _resetVectorClientForTests,
} from '../../api/_lib/upstashVector.ts'

const DIMS = 768
const vec = () => Array.from({ length: DIMS }, (_, i) => (i % 10) / 10)

beforeEach(() => {
  vi.clearAllMocks()
  _resetVectorClientForTests()
  process.env.UPSTASH_VECTOR_REST_URL = 'https://test-123.upstash.io'
  process.env.UPSTASH_VECTOR_REST_TOKEN = 'test-token'
  mockInfo.mockResolvedValue({ dimension: 768, vectorCount: 0 })
})

afterEach(() => {
  delete process.env.UPSTASH_VECTOR_REST_URL
  delete process.env.UPSTASH_VECTOR_REST_TOKEN
  vi.unstubAllGlobals()
})

describe('Upstash Vector wrapper', () => {
  it('upserts with metadata and checks the index dimension once (cached)', async () => {
    await upsertItem({ id: 'item-1', userId: 'u1', kind: 'clothing', text: 'áo thun trắng', category: 'áo', occasion: 'đi chơi', color: 'trắng', vector: vec() })
    expect(MockIndex).toHaveBeenCalledWith({ url: 'https://test-123.upstash.io', token: 'test-token' })
    expect(mockInfo).toHaveBeenCalledTimes(1)
    expect(mockUpsert).toHaveBeenCalledWith({
      id: 'item-1',
      vector: expect.arrayContaining([expect.any(Number)]),
      metadata: { itemId: 'item-1', userId: 'u1', kind: 'clothing', text: 'áo thun trắng', category: 'áo', occasion: 'đi chơi', color: 'trắng' },
    })
    // Lần upsert thứ 2 không gọi info() nữa (đã kiểm tra rồi).
    await upsertItem({ id: 'item-2', userId: 'u1', kind: 'clothing', text: 'quần jean', vector: vec() })
    expect(mockInfo).toHaveBeenCalledTimes(1)
  })

  it('rejects vectors with the wrong dimension before touching the index', async () => {
    await expect(upsertItem({ id: 'x', userId: 'u1', kind: 'clothing', text: 't', vector: [0.1, 0.2] }))
      .rejects.toThrow('768 chiều')
    expect(mockUpsert).not.toHaveBeenCalled()
    await expect(searchSimilar({ vector: [0.1] })).rejects.toThrow('768 chiều')
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('throws a clear error when the index has the wrong dimension', async () => {
    mockInfo.mockResolvedValue({ dimension: 1536, vectorCount: 0 })
    await expect(ensureIndex()).rejects.toThrow('sai số chiều')
  })

  it('throws a clear error when env is missing', async () => {
    delete process.env.UPSTASH_VECTOR_REST_URL
    delete process.env.UPSTASH_VECTOR_REST_TOKEN
    await expect(searchSimilar({ vector: vec() })).rejects.toThrow('UPSTASH_VECTOR_REST_URL')
  })

  it('searches with a metadata filter (user + kind) and maps hits', async () => {
    mockQuery.mockResolvedValue([
      { id: 'item-1', score: 0.92, metadata: { itemId: 'item-1', userId: 'u1', kind: 'clothing', text: 'áo thun trắng', category: 'áo', occasion: 'đi chơi', color: 'trắng' } },
      { id: 'item-2', score: 0.71, metadata: { itemId: 'item-2', userId: 'u1', kind: 'clothing', text: 'quần jean xanh', category: 'quần', occasion: '', color: 'xanh' } },
    ])
    const hits = await searchSimilar({ vector: vec(), limit: 12, filterUserId: 'u1', kind: 'clothing' })
    expect(mockQuery).toHaveBeenCalledWith({
      vector: expect.any(Array),
      topK: 12,
      filter: "userId = 'u1' AND kind = 'clothing'",
      includeMetadata: true,
    })
    expect(hits).toEqual([
      { id: 'item-1', itemId: 'item-1', userId: 'u1', kind: 'clothing', text: 'áo thun trắng', category: 'áo', occasion: 'đi chơi', color: 'trắng', score: 0.92 },
      { id: 'item-2', itemId: 'item-2', userId: 'u1', kind: 'clothing', text: 'quần jean xanh', category: 'quần', occasion: '', color: 'xanh', score: 0.71 },
    ])
  })

  it('escapes single quotes in filter values', async () => {
    mockQuery.mockResolvedValue([])
    await searchSimilar({ vector: vec(), filterUserId: "o'brien" })
    expect(mockQuery.mock.calls[0][0].filter).toBe("userId = 'o''brien'")
  })

  it('deletes by id', async () => {
    await deleteItem('item-9')
    expect(mockDelete).toHaveBeenCalledWith('item-9')
  })
})

describe('embed + upsert (Gemini text-embedding-004, 768 chiều)', () => {
  it('builds embedding text from item fields (no id / image_url)', () => {
    const text = buildEmbeddingText({
      type: 'Áo thun', category: 'áo', color: { primary: 'trắng' },
      pattern: 'trơn', material: 'cotton', enhanced_metadata: { style_tags: ['basic', 'trẻ trung'] },
      occasion_tags: ['đi chơi'],
    })
    expect(text).toContain('Áo thun')
    expect(text).toContain('trắng')
    expect(text).not.toContain('http')
  })

  it('embeds one item then upserts it with the returned vector', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ embeddings: [{ values: vec() }] }),
    }))
    const result = await embedAndUpsertItem({
      apiKey: 'gemini-key',
      item: { id: 'item-1', user_id: 'u1', type: 'Áo thun', category: 'áo', color: 'trắng' },
      fetchImpl,
    })
    expect(result).toEqual({ ok: true, dims: 768 })
    expect(fetchImpl.mock.calls[0][0]).toContain('text-embedding-004')
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({
      id: 'item-1',
      vector: expect.arrayContaining([expect.any(Number)]),
      metadata: expect.objectContaining({ userId: 'u1', kind: 'clothing' }),
    }))
  })

  it('returns empty_text instead of calling Gemini when the item has no text', async () => {
    const fetchImpl = vi.fn()
    const result = await embedAndUpsertItem({ apiKey: 'k', item: { id: 'x' }, fetchImpl })
    expect(result).toEqual({ ok: false, reason: 'empty_text' })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(mockUpsert).not.toHaveBeenCalled()
  })

  it('embedTexts throws a clear error when Gemini returns an error', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'bad key' } }) }))
    await expect(embedTexts({ apiKey: 'bad', texts: ['áo thun'], fetchImpl })).rejects.toThrow('bad key')
  })
})
