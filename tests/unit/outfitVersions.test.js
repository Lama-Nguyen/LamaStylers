import { describe, expect, it } from 'vitest'
import { groupOutfitsByRoot } from '../../src/lib/outfitVersions.js'

describe('groupOutfitsByRoot (v3.1.33)', () => {
  it('gộp các phiên bản của cùng 1 gốc, chỉ hiện phiên bản mới nhất', () => {
    const outfits = [
      { id: 'v1', rootOutfitId: 'root1', versionNumber: 1, createdAt: '2026-12-01T10:00:00Z', routeName: 'Tên cũ' },
      { id: 'v2', rootOutfitId: 'root1', versionNumber: 2, createdAt: '2026-12-01T11:00:00Z', routeName: 'Tên mới' },
      { id: 'solo', rootOutfitId: null, versionNumber: 1, createdAt: '2026-12-01T12:00:00Z', routeName: 'Riêng lẻ' },
    ]
    const grouped = groupOutfitsByRoot(outfits)
    expect(grouped).toHaveLength(2)
    const root = grouped.find((g) => g.outfit.id === 'v2')
    expect(root).toBeDefined()
    expect(root.versionCount).toBe(2)
    expect(root.outfit.routeName).toBe('Tên mới')
    expect(grouped.find((g) => g.outfit.id === 'solo').versionCount).toBe(1)
  })

  it('sắp xếp theo phiên bản mới nhất (mới nhất lên đầu)', () => {
    const outfits = [
      { id: 'a', rootOutfitId: 'ra', versionNumber: 1, createdAt: '2026-12-01T09:00:00Z', routeName: 'A' },
      { id: 'b', rootOutfitId: 'rb', versionNumber: 1, createdAt: '2026-12-01T12:00:00Z', routeName: 'B' },
    ]
    const grouped = groupOutfitsByRoot(outfits)
    expect(grouped[0].outfit.id).toBe('b')
    expect(grouped[1].outfit.id).toBe('a')
  })

  it('outfit không có root_outfit_id thì tự thành 1 nhóm', () => {
    const grouped = groupOutfitsByRoot([
      { id: 'x', createdAt: '2026-12-01T10:00:00Z' },
      { id: 'y', createdAt: '2026-12-01T11:00:00Z' },
    ])
    expect(grouped).toHaveLength(2)
  })

  it('danh sách rỗng → rỗng', () => {
    expect(groupOutfitsByRoot([])).toEqual([])
  })
})
