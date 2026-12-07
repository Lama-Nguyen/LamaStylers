import { supabase } from '../_lib/supabaseAdmin.js';
import { logInfo, logWarn, logError } from '../_lib/logger.js';
import { deleteImages } from '../_lib/cloudinary.js';
import { parseVercelRequest, sendResult } from '../_lib/http.js';

/**
 * cleanupTrigger — Endpoint dọn dẹp định kỳ
 *
 * Được gọi mỗi đêm 01:00 giờ VN bởi GitHub Actions (.github/workflows/cleanup-cron.yml)
 * hoặc, nếu muốn, Cloudflare Workers Cron (cf-workers/cleanup-cron.js) — chỉ cần một trong hai.
 * Xác thực qua header X-Cleanup-Secret (phải khớp env CLEANUP_SECRET).
 *
 * Để test thủ công:
 *   curl -X POST https://<site>.vercel.app/api/cleanupTrigger \
 *     -H "X-Cleanup-Secret: <CLEANUP_SECRET>"
 *
 * Env cần set:
 *   CLEANUP_SECRET           = <random 32-char> — tạo bằng: openssl rand -hex 16
 *   CLOUDINARY_CLOUD_NAME    = (để xóa ảnh mồ côi)
 *   CLOUDINARY_API_KEY       = (để xóa ảnh mồ côi)
 *   CLOUDINARY_API_SECRET    = (để xóa ảnh mồ côi)
 *   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY = (Supabase, xem lib/supabaseAdmin.js)
 *
 * Supabase không có TTL tự động, nên rate_limits và
 * processed_webhooks cũng được dọn thủ công ở đây theo expires_at.
 */





const BATCH_LIMIT     = 400
const STALE_DAYS      = 2
const TXN_TIMEOUT_MIN = 20
const ORPHAN_LIMIT    = 20

function daysAgo(n: any) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000)
}

// Xóa các row đã hết hạn theo expires_at, tối đa BATCH_LIMIT row mỗi lần chạy.
// Trả { deleted } — đếm theo số row select được trước khi xóa.
async function deleteExpiredByIds(table: any, expiresCutoffIso: any) {
  const { data, error } = await supabase
    .from(table)
    .select('id')
    .lt('expires_at', expiresCutoffIso)
    .limit(BATCH_LIMIT)
  if (error) throw new Error(`Đọc ${table} thất bại: ${error.message}`)
  if (!data || data.length === 0) return { deleted: 0 }
  const ids = data.map((r: any) => r.id)
  const { error: delErr } = await supabase.from(table).delete().in('id', ids)
  if (delErr) throw new Error(`Xóa ${table} thất bại: ${delErr.message}`)
  return { deleted: ids.length }
}

async function cleanupHavyQuota() {
  const cutoffStr = daysAgo(STALE_DAYS).toISOString().split('T')[0]
  // havy_quota: PK (user_id, date_key), không có cột expires_at — xóa theo
  // date_key < cutoff. Xóa theo từng date_key (số ngày hết hạn thường rất ít),
  // mỗi lần chạy tối đa BATCH_LIMIT row.
  const { data, error } = await supabase
    .from('havy_quota')
    .select('date_key')
    .lt('date_key', cutoffStr)
    .limit(BATCH_LIMIT)
  if (error) throw new Error(`Đọc havy_quota thất bại: ${error.message}`)
  if (!data || data.length === 0) return { deleted: 0 }
  const keys = [...new Set(data.map((r: any) => r.date_key))]
  for (const key of keys) {
    const { error: delErr } = await supabase.from('havy_quota').delete().eq('date_key', key)
    if (delErr) throw new Error(`Xóa havy_quota thất bại: ${delErr.message}`)
  }
  return { deleted: data.length }
}

async function cleanupFeedbackAttempts() {
  return deleteExpiredByIds('feedback_attempts', new Date().toISOString())
}

async function cleanupExportAttempts() {
  return deleteExpiredByIds('export_attempts', new Date().toISOString())
}

async function cleanupRateLimits() {
  return deleteExpiredByIds('rate_limits', new Date().toISOString())
}

async function cleanupProcessedWebhooks() {
  return deleteExpiredByIds('processed_webhooks', new Date().toISOString())
}

async function cleanupStalePendingTransactions() {
  const cutoff = new Date(Date.now() - TXN_TIMEOUT_MIN * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from('transactions')
    .select('id')
    .eq('status', 'pending')
    .lt('created_at', cutoff)
    .limit(50)
  if (error) throw new Error(`Đọc transactions thất bại: ${error.message}`)
  if (!data || data.length === 0) return { expired: 0 }
  const ids = data.map((r: any) => r.id)
  // Schema đã mở rộng status: 'expired' được phép (patch 2026-11-29).
  const { error: updErr } = await supabase
    .from('transactions')
    .update({ status: 'expired', cancelled_at: new Date().toISOString() })
    .in('id', ids)
  if (updErr) throw new Error(`Cập nhật transactions thất bại: ${updErr.message}`)
  return { expired: ids.length }
}

/**
 * Xóa ảnh mồ côi trên Cloudinary.
 *
 * Tìm clothing_items đã bị soft-delete và đã QUA hạn khôi phục
 * (expires_at < now, set bởi deleteClothing.js = deleted_at + 30 ngày)
 * → gọi Cloudinary API xóa ảnh → xóa image_public_id / image_url khỏi Supabase.
 *
 * QUAN TRỌNG: lọc theo `expires_at` (không phải `deleted_at != null`) để tôn
 * trọng đúng cửa sổ khôi phục 30 ngày — nếu xóa ảnh ngay từ đêm đầu tiên sau
 * soft-delete thì "recovery window" chỉ còn là ảo, doc nói còn 30
 * ngày nhưng ảnh đã mất.
 *
 * Giới hạn ORPHAN_LIMIT (20) mỗi lần chạy để tránh timeout 10s.
 * Các ảnh còn lại sẽ được xử lý ở lần chạy tiếp theo (mỗi đêm).
 */
async function cleanupOrphanedCloudinaryImages() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME
  const apiKey    = process.env.CLOUDINARY_API_KEY
  const apiSecret = process.env.CLOUDINARY_API_SECRET

  if (!cloudName || !apiKey || !apiSecret) {
    return { skipped: true, reason: 'Cloudinary env not set' }
  }

  const { data: rows, error } = await supabase
    .from('clothing_items')
    .select('id, image_public_id')
    .lt('expires_at', new Date().toISOString())
    .limit(ORPHAN_LIMIT)
  if (error) throw new Error(`Đọc clothing_items thất bại: ${error.message}`)

  if (!rows || rows.length === 0) return { deleted: 0 }

  // rowsByPublicId: để đối chiếu kết quả bulk delete (map publicId → row)
  // ngược lại đúng row cần update — chỉ những publicId Cloudinary
  // xác nhận đã xóa (hoặc vốn đã không tồn tại) mới được coi là dọn xong.
  const rowsByPublicId = new Map()
  for (const row of rows) {
    if (row.image_public_id) rowsByPublicId.set(row.image_public_id, row)
  }

  if (rowsByPublicId.size === 0) return { deleted: 0, attempted: rows.length }

  let deleteResult
  try {
    // Bulk API — 1 call cho tối đa 100 ID, thay vì trước đây fetch() thủ công
    // + tự ký HMAC signature tuần tự từng cái (tối đa 20 round-trip mạng nối
    // tiếp, dễ cộng dồn vượt 10s hard-kill khi ORPHAN_LIMIT đầy).
    deleteResult = await deleteImages(Array.from(rowsByPublicId.keys()))
  } catch (e: any) {
    logWarn('cleanupTrigger', null, 'Bulk Cloudinary delete_resources thất bại', { error: e.message })
    return { deleted: 0, attempted: rows.length, error: e.message }
  }

  // Schema clothing_items không có cột cleaned_at như DB cũ cũ — chỉ
  // null 2 cột ảnh (set null = xóa field, theo FIELD_MAP.md).
  const toDelete = []
  for (const [publicId, row] of rowsByPublicId) {
    // deleted object chứa mọi public_id Cloudinary đã xử lý (dù kết quả là
    // đã xóa hay vốn đã không tồn tại) — key có mặt là đủ, không cần biết
    // chính xác giá trị chuỗi bên trong là gì (khác định dạng tuỳ version SDK).
    if (Object.prototype.hasOwnProperty.call(deleteResult.deleted || {}, publicId)) {
      const { error: updErr } = await supabase
        .from('clothing_items')
        .update({ image_public_id: null, image_url: null })
        .eq('id', row.id)
      if (updErr) {
        logWarn('cleanupTrigger', null, 'Xóa cột ảnh clothing_items thất bại', { publicId, error: updErr.message })
        continue
      }
      toDelete.push(publicId)
    } else {
      logWarn('cleanupTrigger', null, 'Cloudinary bulk delete: publicId vắng mặt trong kết quả', {
        publicId, deletedKeys: Object.keys(deleteResult.deleted || {}),
      })
    }
  }

  return { deleted: toDelete.length, attempted: rows.length }
}

/**
 * Xóa ảnh Cloudinary mồ côi do upload thành công nhưng lưu Supabase thất bại.
 *
 * uploadClothingImage() ghi 1 row pending_uploads ngay sau khi upload
 * lên Cloudinary xong, kèm expires_at = +7 ngày. saveClothingItem() xoá row này
 * NGAY khi ghi clothing_items thành công. Vậy nếu 1 row pending_uploads vẫn còn
 * tồn tại SAU expires_at → chắc chắn bước ghi đã thất bại giữa chừng
 * (mất mạng, lỗi client, đóng app giữa chừng...) — ảnh trên Cloudinary bị mồ côi,
 * an toàn để xoá.
 */
async function cleanupOrphanedPendingUploads() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME
  const apiKey    = process.env.CLOUDINARY_API_KEY
  const apiSecret = process.env.CLOUDINARY_API_SECRET

  if (!cloudName || !apiKey || !apiSecret) {
    return { skipped: true, reason: 'Cloudinary env not set' }
  }

  const { data: rows, error } = await supabase
    .from('pending_uploads')
    .select('id, public_id')
    .lt('expires_at', new Date().toISOString())
    .limit(ORPHAN_LIMIT)
  if (error) throw new Error(`Đọc pending_uploads thất bại: ${error.message}`)

  if (!rows || rows.length === 0) return { deleted: 0 }

  // rowsByPublicId: id của bảng này vốn là publicId Cloudinary (public_id
  // chỉ là cột mirror, có thể trống) nên mọi row đều có ảnh cần dọn.
  const rowsByPublicId = new Map()
  let deleted = 0

  for (const row of rows) {
    const publicId = row.public_id || row.id
    rowsByPublicId.set(publicId, row)
  }

  if (rowsByPublicId.size > 0) {
    try {
      // Bulk API thay vì fetch() thủ công + tự ký HMAC tuần tự từng cái —
      // cùng lý do như cleanupOrphanedCloudinaryImages ở trên.
      const deleteResult = await deleteImages(Array.from(rowsByPublicId.keys()))
      for (const [publicId, row] of rowsByPublicId) {
        if (Object.prototype.hasOwnProperty.call(deleteResult.deleted || {}, publicId)) {
          const { error: delErr } = await supabase.from('pending_uploads').delete().eq('id', row.id)
          if (!delErr) deleted++
        } else {
          logWarn('cleanupTrigger', null, 'Cloudinary bulk delete (pending_uploads): publicId vắng mặt trong kết quả', {
            publicId, deletedKeys: Object.keys(deleteResult.deleted || {}),
          })
        }
      }
    } catch (e: any) {
      logWarn('cleanupTrigger', null, 'Bulk Cloudinary delete_resources (pending_uploads) thất bại', { error: e.message })
    }
  }

  return { deleted, attempted: rows.length }
}

async function handleRequest(ctx: any): Promise<any> {
  if (ctx.method !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' }
  }

  const secret   = process.env.CLEANUP_SECRET
  const provided = ctx.headers['x-cleanup-secret']
  if (!secret || !provided || provided !== secret) {
    return { statusCode: 401, body: 'Unauthorized' }
  }

  const startTime = Date.now()
  const results: any = {}
  const errors: any = {}

  // Chạy từng bước độc lập — 1 bước lỗi (vd. Supabase index thiếu, Cloudinary
  // rate-limit) không được phép chặn các bước dọn dẹp còn lại. Trước đây cả 6
  // bước nằm trong 1 try/catch dùng chung: bước nào throw là các bước SAU nó
  // (theo thứ tự khai báo) không bao giờ chạy nữa, đêm nào cũng vậy.
  const steps: [string, () => Promise<any>][] = [
    ['havyQuota',          cleanupHavyQuota],
    ['feedbackAttempts',   cleanupFeedbackAttempts],
    ['exportAttempts',     cleanupExportAttempts],
    ['rateLimits',         cleanupRateLimits],
    ['processedWebhooks',  cleanupProcessedWebhooks],
    ['transactions',       cleanupStalePendingTransactions],
    ['orphanImages',       cleanupOrphanedCloudinaryImages],
    ['pendingUploads',     cleanupOrphanedPendingUploads],
  ]

  for (const [key, fn] of steps) {
    try {
      results[key] = await fn()
    } catch (e: any) {
      errors[key] = e.message
      logError('cleanupTrigger', null, `Cleanup step '${key}' lỗi`, { error: e.message })
    }
  }

  const elapsed = Date.now() - startTime
  const success = Object.keys(errors).length === 0
  logInfo('cleanupTrigger', null, 'Cleanup hoàn thành', { elapsed, results, errors })

  return {
    // 500 (không phải 207) để `curl --fail-with-body` trong GitHub Actions fail → có email cảnh báo
    statusCode: success ? 200 : 500,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ success, elapsed, results, errors }),
  }
}

export default async function handler(req: any, res: any): Promise<void> {
  const result = await handleRequest(parseVercelRequest(req))
  sendResult(res, result)
}
