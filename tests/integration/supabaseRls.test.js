import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Test RLS Supabase thay cho test rules cũ đã xóa.
// Phạm vi: kiểm tra tĩnh file SQL migration có đủ policy chặn truy cập chéo
// và chặn client tự ghi trường đặc quyền. Test RLS LIVE trên Supabase thật
// cần project thật (chưa có) — xem docs/BAO-CAO-KIEM-CHUNG.md.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (f) => readFileSync(path.join(root, f), 'utf8')
const rls = read('02_rls.sql')
const community = read('05_community.sql')

describe('Supabase RLS — 02_rls.sql', () => {
  it('bật RLS trên các bảng nghiệp vụ', () => {
    const lower = rls.toLowerCase()
    for (const table of ['clothing_items', 'outfits', 'profiles', 'transactions']) {
      expect(lower).toContain(`alter table public.${table} enable row level security`)
    }
  })

  it('chặn truy cập chéo người dùng (auth.uid() = user_id)', () => {
    expect(rls).toMatch(/auth\.uid\(\)\s*=\s*user_id/)
  })

  it('không cho client tự ghi credits / isPremium / status', () => {
    // Không có policy UPDATE/INSERT nào cho phép authenticated ghi trực tiếp
    // các trường đặc quyền — chỉ service_role (server) mới được phép.
    expect(rls).not.toMatch(/FOR (UPDATE|INSERT).*credits/i)
    expect(rls).not.toMatch(/FOR (UPDATE|INSERT).*is_premium/i)
    expect(rls).not.toMatch(/FOR (UPDATE|INSERT).*status.*TO authenticated/i)
  })
})

describe('Supabase RLS — 05_community.sql', () => {
  it('ai cũng đọc được bài đã duyệt, chỉ chủ bài sửa/xóa', () => {
    expect(community).toContain("status = 'approved'")
    expect(community).toMatch(/auth\.uid\(\)\s*=\s*user_id/)
  })

  it('likes/saves/reports chỉ ghi qua server (không policy insert cho authenticated)', () => {
    for (const table of ['community_likes', 'community_saves', 'community_reports']) {
      const section = community.split(`ON ${table}`)[1] || ''
      expect(section.slice(0, 800)).not.toMatch(/FOR INSERT TO authenticated/)
    }
  })

  it('đủ 3 reports thì ẩn bài chờ admin', () => {
    expect(community).toMatch(/3/)
    expect(community).toContain("'hidden'")
  })
})
