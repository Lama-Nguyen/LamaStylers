import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { getVietnamDateKey } from '../_lib/rateLimits.js';
import { createMissionService } from '../_lib/missionsCore.js';

/**
 * grantCredits — GIỮ để tương thích client cũ. Nay chỉ là lớp mỏng trên missionsCore:
 * server xác minh tiến độ thật trước khi cộng (trước đây 'first_upload' cộng +3 mà
 * không kiểm tra user đã thêm đồ chưa). Client mới dùng /api/missions.
 */






const service = createMissionService({
  supabase,
  getDateKey: getVietnamDateKey,
})

const TYPE_TO_MISSION = { daily_login: 'daily_login', first_upload: 'first_upload' }

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const type = (request.data || {}).type
  if (!(TYPE_TO_MISSION as any)[type]) {
    throw new HttpsError('invalid-argument', `Loại credit không hợp lệ: ${type}`)
  }
  return service.claimMission(uid, (TYPE_TO_MISSION as any)[type])
})

export default handler
