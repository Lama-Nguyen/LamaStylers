import { withAuth, HttpsError, supabase } from '../_lib/withAuth.js';
import { runEnhanceProviderChain, parseJson } from '../_lib/aiProviderChain.js';
import { withTimeoutGuard } from '../_lib/withTimeout.js';
import { embedAndUpsertItem } from '../_lib/upstashVector.js';

async function readIsPremium(uid: any) {
  try {
    const { data, error } = await supabase.from('profiles').select('is_premium, premium_expiry').eq('id', uid).single()
    if (error || !data) return false
    const expiry = data.premium_expiry ? new Date(data.premium_expiry) : null
    const expired = expiry instanceof Date && !isNaN(expiry.getTime()) && expiry < new Date()
    return data.is_premium === true && !expired
  } catch (e: any) {
    return false
  }
}

// Khóa chống chạy song song qua bảng generation_locks (id text PK).
// Acquire = insert; trùng PK + chưa hết hạn = đang bị khóa; hết hạn thì
// takeover bằng update có điều kiện expires_at <= now (chỉ 1 bên thắng).
async function acquireGenerationLock(lockId: any, uid: any, ttlMs: any) {
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()
  const { error } = await supabase.from('generation_locks')
    .insert({ id: lockId, user_id: uid, expires_at: expiresAt })
  if (!error) return true
  if (error.code !== '23505') throw error
  const { data: updated, error: updErr } = await supabase.from('generation_locks')
    .update({ user_id: uid, expires_at: expiresAt })
    .eq('id', lockId).lte('expires_at', new Date().toISOString()).select('id')
  if (updErr) throw updErr
  return Array.isArray(updated) && updated.length > 0
}

async function releaseGenerationLock(lockId: any) {
  await supabase.from('generation_locks').delete().eq('id', lockId)
}

const vercelHandler = withAuth(async (request: any) => {
  const uid = request.auth.uid

  const isPremium = await readIsPremium(uid)
  if (!isPremium) {
    throw new HttpsError('permission-denied', 'Tính năng này chỉ dành cho tài khoản Premium 💎')
  }

  const { itemId, isPreview: isPreviewFlag, type, color, pattern, material, fit, userApiKey } = request.data

  if (!itemId || !type || !color) {
    throw new HttpsError('invalid-argument', 'Thiếu thông tin món đồ (itemId, type, color)')
  }

  const isPreview = isPreviewFlag === true || itemId === '_preview'

  if (!isPreview) {
    const { data: item, error: itemErr } = await supabase.from('clothing_items').select('user_id').eq('id', itemId).single()
    if (itemErr || !item) {
      throw new HttpsError('not-found', 'Không tìm thấy món đồ')
    }
    if (item.user_id !== uid) {
      throw new HttpsError('permission-denied', 'Không có quyền với món đồ này')
    }
  }

  // Concurrency lock — cùng pattern với analyzeClothing.js/generateOutfits.js/editOutfit.js.
  // Trước đây thiếu lock: 2 request đồng thời (double-tap, 2 tab) đều pass qua
  // rateCheck rồi cùng gọi AI provider (tốn phí ngoài 2 lần cho 1 lượt cần thiết).
  const lockId = `${uid}_enhanceClothingAnalysis`
  const acquired = await acquireGenerationLock(lockId, uid, 15_000)

  if (!acquired) {
    throw new HttpsError('already-exists', 'Đang có yêu cầu phân tích chi tiết khác. Vui lòng chờ.')
  }

  try {
    let raw, providerUsed
    try {
      const result = await withTimeoutGuard(
        () => runEnhanceProviderChain({ type, color, pattern, material, fit, userApiKey: userApiKey || null }),
        50_000,
        'Phân tích chi tiết mất quá nhiều thời gian. Vui lòng thử lại sau nhé!'
      )
      raw          = result.raw
      providerUsed = result.providerUsed
    } catch (e: any) {
      if (e.code === 'deadline-exceeded') throw new HttpsError('deadline-exceeded', e.message)
      console.error('[enhanceClothingAnalysis] error:', e)
      throw new HttpsError('internal', 'Không thể phân tích chi tiết lúc này. Thử lại sau nhé!')
    }

    let enhancedMetadata
    try {
      enhancedMetadata = parseJson(raw)
    } catch (_: any) {
      // (v3.1.16) Gemma (nấc fallback mới) đôi khi bọc JSON trong câu chữ —
      // thử cắt khối {...} ngoài cùng trước khi báo lỗi.
      const braceMatch = String(raw || '').match(/\{[\s\S]*\}/)
      if (!braceMatch) throw new HttpsError('internal', 'AI trả về dữ liệu không hợp lệ. Thử lại nhé!')
      try {
        enhancedMetadata = JSON.parse(braceMatch[0])
      } catch {
        throw new HttpsError('internal', 'AI trả về dữ liệu không hợp lệ. Thử lại nhé!')
      }
    }

    if (!enhancedMetadata.style && !enhancedMetadata.occasion) {
      throw new HttpsError('internal', 'Kết quả phân tích không đầy đủ. Thử lại sau nhé!')
    }

    if (!isPreview) {
      const { error: updErr } = await supabase.from('clothing_items').update({
        enhanced_metadata: {
          ...enhancedMetadata,
          tags:         Array.isArray(enhancedMetadata.tags) ? enhancedMetadata.tags.slice(0, 5) : [],
          analyzed_at:  new Date().toISOString(),
          provider_used: providerUsed,
        },
        analysis_type: 'detailed',
      }).eq('id', itemId)
      if (updErr) throw new HttpsError('internal', 'Không thể lưu kết quả phân tích. Thử lại nhé!')

      // RAG hybrid: tạo embedding cho món vừa phân tích chi tiết để lần sau
      // Hạ Vy tìm được bằng ngữ nghĩa. Best-effort — lỗi embed không được
      // làm hỏng kết quả enhance (món vẫn dùng được qua keyword fallback).
      try {
        
        const embedKey = (typeof userApiKey === 'string' && userApiKey.trim().length > 10)
          ? userApiKey.trim()
          : process.env.GEMINI_API_KEY
        if (embedKey) {
          await embedAndUpsertItem({
            apiKey: embedKey,
            item: {
              id: itemId, user_id: uid, type, color, pattern, material, fit,
              enhanced_metadata: enhancedMetadata,
            },
          })
        }
      } catch (e: any) {
         
        console.warn('[enhanceClothingAnalysis] embed thất bại (bỏ qua, dùng keyword fallback):', e.message)
      }
    }

    return { success: true, enhancedMetadata, providerUsed }
  } finally {
    await releaseGenerationLock(lockId).catch(() => {})
  }
})


export default vercelHandler
