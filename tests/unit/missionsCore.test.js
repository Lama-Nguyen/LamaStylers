import { describe, expect, it } from 'vitest'
import {  createMissionService  } from '../../api/_lib/missionsCore.ts'

// Supabase giả tối thiểu: profiles, clothing_items, outfits + RPC add_credits.
// Test cũ dùng DB giả — đã bỏ
// khi chuyển sang Supabase, vì createMissionService giờ nhận { supabase }.
function makeSupabase({ user, items = [], outfits = [], havyDays = [] }) {
  const store = { user: { ...user } }
  const query = (table) => {
    const state = { table, filters: [], limitN: null }
    const q = {
      select: () => q,
      eq: (k, v) => { state.filters.push(['eq', k, v]); return q },
      is: (k, v) => { state.filters.push(['is', k, v]); return q },
      gte: (k, v) => { state.filters.push(['gte', k, v]); return q },
      limit: (n) => { state.limitN = n; return q },
      maybeSingle: async () => {
        if (table === 'profiles') return { data: { ...store.user }, error: null }
        return { data: null, error: null }
      },
      single: async () => ({ data: { ...store.user }, error: null }),
    }
    // count helpers dùng .select().eq().is().gte().limit() rồi await trực tiếp:
    // gte trên created_at/date_key so chuỗi ISO (đủ cho test); row thiếu field
    // thì coi như qua filter (không xác định được thời gian).
    q.then = (resolve) => {
      let rows = table === 'clothing_items' ? items.filter(i => i.deleted_at == null)
        : table === 'outfits' ? outfits
        : table === 'havy_quota' ? havyDays.map(d => ({ date_key: d }))
        : []
      for (const [op, k, v] of state.filters) {
        if (op === 'gte') rows = rows.filter(r => r[k] == null || String(r[k]) >= String(v))
        if (op === 'is' && v === null) rows = rows.filter(r => r[k] == null)
      }
      if (state.limitN != null) rows = rows.slice(0, state.limitN)
      resolve({ data: rows, error: null })
    }
    return q
  }
  return {
    store,
    from: (table) => {
      const q = query(table)
      q.update = (patch) => ({
        eq: async () => {
          Object.assign(store.user, patch)
          return { error: null }
        },
      })
      return q
    },
    rpc: async (name, args) => {
      if (name === 'add_credits') {
        store.user.credits = (store.user.credits || 0) + args.p_amount
        return { data: store.user.credits, error: null }
      }
      return { data: null, error: new Error('unknown rpc ' + name) }
    },
  }
}
const svc = (sb, dateKey = '2026-11-25') => createMissionService({ supabase: sb, getDateKey: () => dateKey })

describe('missions: credit chỉ cộng khi user tự bấm nhận và đủ điều kiện', () => {
  it('daily_login: nhận 1 lần/ngày, ngày mới nhận lại được', async () => {
    const sb = makeSupabase({ user: { credits: 5 } })
    const r1 = await svc(sb).claimMission('u1', 'daily_login')
    expect(r1.granted).toBe(true)
    expect(r1.creditsTotal).toBe(7)
    const r2 = await svc(sb).claimMission('u1', 'daily_login')
    expect(r2.granted).toBe(false)
    expect(r2.reason).toBe('already_claimed')
    expect(sb.store.user.credits).toBe(7)
    const r3 = await svc(sb, '2026-11-26').claimMission('u1', 'daily_login')
    expect(r3.granted).toBe(true)
    expect(sb.store.user.credits).toBe(9)
  })

  it('first_upload: không có đồ thì KHÔNG được nhận; món đã xoá mềm không tính', async () => {
    const empty = makeSupabase({ user: { credits: 0 }, items: [] })
    expect((await svc(empty).claimMission('u1', 'first_upload')).reason).toBe('not_completed')
    const deleted = makeSupabase({ user: { credits: 0 }, items: [{ deleted_at: '2026-11-25T00:00:00.000Z' }] })
    expect((await svc(deleted).claimMission('u1', 'first_upload')).reason).toBe('not_completed')
    expect(deleted.store.user.credits).toBe(0)

    const ok = makeSupabase({ user: { credits: 0 }, items: [{}] })
    const r = await svc(ok).claimMission('u1', 'first_upload')
    expect(r.granted).toBe(true)
    expect(ok.store.user.first_upload_credited).toBe(true)
    expect((await svc(ok).claimMission('u1', 'first_upload')).reason).toBe('already_claimed')
  })

  it('wardrobe_5 cần đủ 5 món; ghi dấu vào mission_claims và chỉ nhận 1 lần', async () => {
    const few = makeSupabase({ user: { credits: 0 }, items: [{}, {}, {}] })
    expect((await svc(few).claimMission('u1', 'wardrobe_5')).reason).toBe('not_completed')
    const sb = makeSupabase({ user: { credits: 1 }, items: [{}, {}, {}, {}, {}] })
    const r = await svc(sb).claimMission('u1', 'wardrobe_5')
    expect(r.granted).toBe(true)
    expect(sb.store.user.mission_claims.wardrobe_5).toBe('2026-11-25')
    expect((await svc(sb).claimMission('u1', 'wardrobe_5')).granted).toBe(false)
    expect(sb.store.user.credits).toBe(4)
  })

  it('profile_body và first_outfit dựa trên dữ liệu thật', async () => {
    const no = makeSupabase({ user: { credits: 0, body_measurements: {} }, outfits: [] })
    expect((await svc(no).claimMission('u1', 'profile_body')).granted).toBe(false)
    expect((await svc(no).claimMission('u1', 'first_outfit')).granted).toBe(false)
    const yes = makeSupabase({ user: { credits: 0, body_measurements: { height: 170 } }, outfits: [{}] })
    expect((await svc(yes).claimMission('u1', 'profile_body')).granted).toBe(true)
    expect((await svc(yes).claimMission('u1', 'first_outfit')).granted).toBe(true)
  })

  it('weekly: chỉ tính tiến độ trong tuần (thứ 2), nhận xong tuần sau nhận lại được', async () => {
    // Hôm nay 2026-11-25 là thứ 4 → tuần bắt đầu thứ 2 2026-11-23.
    const mk = (outs) => makeSupabase({ user: { credits: 0 }, outfits: outs })
    const old = mk([{ created_at: '2026-11-20T10:00:00.000Z' }, { created_at: '2026-11-21T10:00:00.000Z' }, { created_at: '2026-11-22T10:00:00.000Z' }])
    expect((await svc(old).claimMission('u1', 'weekly_outfits_3')).reason).toBe('not_completed')
    const cur = mk([
      { created_at: '2026-11-23T10:00:00.000Z' },
      { created_at: '2026-11-24T10:00:00.000Z' },
      { created_at: '2026-11-25T10:00:00.000Z' },
    ])
    const r = await svc(cur).claimMission('u1', 'weekly_outfits_3')
    expect(r.granted).toBe(true)
    expect(r.amount).toBe(5)
    expect(cur.store.user.mission_claims.weekly_outfits_3).toBe('2026-11-23')
    expect((await svc(cur).claimMission('u1', 'weekly_outfits_3')).reason).toBe('already_claimed')
    // Sang tuần mới (thứ 2 2026-11-30): khóa tuần cũ hết hiệu lực.
    const nextWeek = await svc(cur, '2026-11-30').listMissions('u1')
    const by = Object.fromEntries(nextWeek.missions.map(m => [m.id, m]))
    expect(by.weekly_outfits_3.status).toBe('locked')
  })

  it('weekly_havy_3 đếm số NGÀY chat khác nhau trong tuần, không phải số tin', async () => {
    const sb = makeSupabase({ user: { credits: 0 }, havyDays: ['2026-11-23', '2026-11-24'] })
    expect((await svc(sb).claimMission('u1', 'weekly_havy_3')).reason).toBe('not_completed')
    const ok = makeSupabase({ user: { credits: 0 }, havyDays: ['2026-11-23', '2026-11-24', '2026-11-25'] })
    const r = await svc(ok).claimMission('u1', 'weekly_havy_3')
    expect(r.granted).toBe(true)
    expect(r.amount).toBe(4)
  })

  it('streak điểm danh: nối ngày +1, đứt ngày reset về 1, thưởng tăng theo streak', async () => {
    const sb = makeSupabase({ user: { credits: 0 } })
    const d1 = await svc(sb, '2026-11-23').claimMission('u1', 'daily_login')
    expect(d1.granted).toBe(true)
    expect(d1.amount).toBe(2)
    expect(d1.streak).toBe(1)
    const d2 = await svc(sb, '2026-11-24').claimMission('u1', 'daily_login')
    expect(d2.amount).toBe(2)
    expect(d2.streak).toBe(2)
    const d3 = await svc(sb, '2026-11-25').claimMission('u1', 'daily_login')
    expect(d3.amount).toBe(3) // streak 3 → +1
    expect(d3.streak).toBe(3)
    // Nghỉ 2 ngày (26, 27) rồi điểm danh lại 28/11: streak đứt, về 1, thưởng 2.
    const d4 = await svc(sb, '2026-11-28').claimMission('u1', 'daily_login')
    expect(d4.amount).toBe(2)
    expect(d4.streak).toBe(1)
    const { missions } = await svc(sb, '2026-11-28').listMissions('u1')
    const by = Object.fromEntries(missions.map(m => [m.id, m]))
    expect(by.daily_login.streak).toBe(1)
  })

  it('missionId lạ bị từ chối; list trả đúng trạng thái', async () => {
    const sb = makeSupabase({ user: { credits: 2, last_credit_date: '2026-11-25' }, items: [{}, {}] })
    expect((await svc(sb).claimMission('u1', 'hack_me')).reason).toBe('unknown_mission')
    const { missions, credits } = await svc(sb).listMissions('u1')
    const by = Object.fromEntries(missions.map(m => [m.id, m]))
    expect(credits).toBe(2)
    expect(by.daily_login.status).toBe('claimed')
    expect(by.first_upload.status).toBe('claimable')
    expect(by.wardrobe_5.status).toBe('locked')
    expect(by.wardrobe_5.current).toBe(2)
    expect(by.profile_body.status).toBe('locked')
  })

  it('cột mốc chuỗi điểm danh: đủ 7 ngày nhận +10, đủ 30 ngày nhận +25, mỗi cột mốc 1 lần', async () => {
    const mk = (streak, date) => makeSupabase({ user: {
      credits: 0,
      mission_claims: { daily_login_streak: streak, daily_login_streak_date: date },
    } })
    const few = mk(5, '2026-11-25')
    expect((await svc(few).claimMission('u1', 'streak_7')).reason).toBe('not_completed')
    const seven = mk(7, '2026-11-25')
    const r7 = await svc(seven).claimMission('u1', 'streak_7')
    expect(r7.granted).toBe(true)
    expect(r7.amount).toBe(10)
    expect((await svc(seven).claimMission('u1', 'streak_7')).reason).toBe('already_claimed')
    expect((await svc(seven).claimMission('u1', 'streak_30')).reason).toBe('not_completed')
    const thirty = mk(30, '2026-11-25')
    const r30 = await svc(thirty).claimMission('u1', 'streak_30')
    expect(r30.granted).toBe(true)
    expect(r30.amount).toBe(25)
    // List hiện tiến độ cột mốc và streak.
    const { missions } = await svc(seven).listMissions('u1')
    const by = Object.fromEntries(missions.map(m => [m.id, m]))
    expect(by.streak_7.status).toBe('claimed')
    expect(by.streak_7.current).toBe(7)
    expect(by.streak_7.streak).toBe(7)
  })

  it('daily_login hiển thị thưởng sẽ nhận khi bấm (nối streak), không phải thưởng streak hiện tại', async () => {
    // Streak 2 (điểm danh 23, 24/11), hôm nay 25/11 chưa nhận → bấm sẽ nối lên 3, thưởng 3.
    const sb = makeSupabase({ user: {
      credits: 0,
      mission_claims: { daily_login_streak: 2, daily_login_streak_date: '2026-11-24' },
    } })
    const { missions } = await svc(sb, '2026-11-25').listMissions('u1')
    const by = Object.fromEntries(missions.map(m => [m.id, m]))
    expect(by.daily_login.reward).toBe(3)
    expect(by.daily_login.description).toContain('nối chuỗi 2 ngày')
    // Đã nhận hôm nay: hiện chuỗi và thưởng ngày mai.
    const done = makeSupabase({ user: {
      credits: 0, last_credit_date: '2026-11-25',
      mission_claims: { daily_login_streak: 3, daily_login_streak_date: '2026-11-25' },
    } })
    const { missions: m2 } = await svc(done, '2026-11-25').listMissions('u1')
    const by2 = Object.fromEntries(m2.map(m => [m.id, m]))
    expect(by2.daily_login.status).toBe('claimed')
    expect(by2.daily_login.description).toContain('Quay lại ngày mai')
  })
})
