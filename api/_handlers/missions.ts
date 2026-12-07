import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { logInfo } from '../_lib/logger.js';
import { getVietnamDateKey } from '../_lib/rateLimits.js';
import { createMissionService } from '../_lib/missionsCore.js';

/**
 * missions — danh sách + nhận nhiệm vụ credit.
 *   POST /api/missions { action: 'list' }
 *   POST /api/missions { action: 'claim', missionId }
 * Credit CHỈ được cộng khi user chủ động gọi 'claim' và server xác minh tiến độ.
 */







const service = createMissionService({
  supabase,
  getDateKey: getVietnamDateKey,
})

const handler = withAuth(async (request: any) => {
  const { uid } = request.auth
  const { action, missionId } = request.data || {}

  if (action === 'list') return service.listMissions(uid)

  if (action === 'claim') {
    if (typeof missionId !== 'string' || !missionId) {
      throw new HttpsError('invalid-argument', 'Thiếu missionId')
    }
    const result: any = await service.claimMission(uid, missionId)
    if (result.granted) logInfo('missions', uid, `Nhận ${result.amount} credit (${missionId})`)
    return result
  }

  throw new HttpsError('invalid-argument', 'action không hợp lệ')
})

export default handler
