// ============================================================
// Lama Stylers — Outfit bằng Supabase (THAY src/services/outfitService.js)
// Chỉ thay phần ĐỌC/GHI TRỰC TIẾP DB. Phần tạo outfit bằng AI
// (generateOutfits / editOutfit) GIỮ NGUYÊN qua callApi, vì AI chạy
// ở API Vercel — chỉ đổi token từ Supabase getSession()
// sang Supabase session, xem src/services/callApi.supabase.js.
// ============================================================
import { supabase } from './supabase'
import { callApi, invokeBackgroundFunction } from './callApi'
import { getGeminiApiKey } from './apiKeyService'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Map row Supabase (snake_case) -> object UI dùng (camelCase).
// Trước đây getOutfits trả raw row nên outfit.itemImages luôn undefined
// và thumbnail ở Home/Outfits/Favorites trắng toàn bộ.
// item_images là text[] đã ghi lúc tạo/sửa outfit (xem
// generateOutfits-background.js / editOutfit.js); outfit cũ tạo trước
// khi có cột này thì itemImages = [] và UI hiện fallback, không crash.
export const mapOutfit = (row) => {
  if (!row) return row
  return {
    ...row,
    itemImages: Array.isArray(row.item_images) ? row.item_images : [],
    routeName: row.title || row.routeName || 'Outfit',
    rootOutfitId: row.root_outfit_id ?? row.rootOutfitId ?? null,
    parentOutfitId: row.parent_outfit_id ?? row.parentOutfitId ?? null,
    versionNumber: row.version_number ?? row.versionNumber ?? 1,
    isFavorite: row.is_favorite ?? row.isFavorite ?? false,
    wornCount: row.worn_count ?? row.wornCount ?? 0,
    lastWornAt: row.last_worn_at ?? row.lastWornAt ?? null,
    createdAt: row.created_at ?? row.createdAt ?? null,
  }
}
const mapOutfits = (rows) => (rows || []).map(mapOutfit)

// generateOutfits / editOutfit: GIỮ NGUYÊN logic cũ, chỉ đổi 1 chỗ:
// lúc job completed, đọc outfit từ Supabase.
export const generateOutfits = async (uid, userText = null, onProgress = null, signal = null, onJobCreated = null) => {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
  onProgress?.({ status: 'validating', progress: 3, message: 'Đang kiểm tra tủ đồ...' })

  let job
  try {
    job = await callApi('generateOutfits', { userId: uid, userText }, { timeout: 60_000, retry: false })
  } catch (error) {
    const wrapped = new Error(error.message || 'Không thể khởi tạo tác vụ tạo outfit.')
    wrapped.code = error.code
    wrapped.safeToRefund = true
    if (error.code === 'failed-precondition') wrapped.message = 'Cần ít nhất 2 món quần áo để tạo outfit.'
    if (error.code === 'already-exists') wrapped.message = 'Đang có yêu cầu tạo outfit khác. Vui lòng chờ.'
    throw wrapped
  }
  if (!job?.jobId) throw Object.assign(new Error('Máy chủ không tạo được mã tác vụ.'), { safeToRefund: true })

  // (v3.1.13) Báo jobId ngay khi tạo xong để trang lưu vào localStorage —
  // thoát trang/reload vẫn resume được thay vì mất tiến độ.
  onJobCreated?.(job.jobId)
  return pollOutfitJob(uid, job.jobId, onProgress, signal, 30 * 60_000, userText)
}

// Poll một job đã có (dùng cho cả lần tạo mới lẫn resume sau khi reload).
// Trả về giống generateOutfits khi completed; throw kèm jobId khi timeout.
export const pollOutfitJob = async (uid, jobId, onProgress = null, signal = null, deadlineMs = 30 * 60_000, userText = null) => {
  const apiKey = getGeminiApiKey() || undefined
  const sendWorker = () =>
    invokeBackgroundFunction('generateOutfits-background', {
      jobId, userId: uid, userText, userApiKey: apiKey,
    }).catch(() => null)
  await sendWorker()

  let lastInvokeAt = Date.now()
  let delay = 3000
  let consecutivePollErrors = 0
  const deadline = Date.now() + deadlineMs
  while (Date.now() < deadline) {
    if (signal?.aborted) throw Object.assign(new DOMException('Stopped tracking', 'AbortError'), { safeToRefund: false, jobId })
    await sleep(delay)
    let state
    try {
      state = await callApi('getOutfitGenerationJob', { jobId }, { timeout: 30_000, retry: false })
      consecutivePollErrors = 0
    } catch (error) {
      if (error.code === 'not-found') throw Object.assign(new Error(error.message), { safeToRefund: true })
      // (v3.1.33) Trước đây lỗi poll bị nuốt im lặng: thanh tiến độ
      // kẹt cứng ở 3% mà không báo gì. Lỗi 3 lần liên tiếp thì dừng
      // và báo rõ để user thử lại, thay vì chờ hết 30 phút.
      consecutivePollErrors += 1
      if (consecutivePollErrors >= 3) {
        throw Object.assign(new Error('Không theo dõi được tiến độ tạo outfit (mạng/máy chủ chập chờn). Tác vụ có thể vẫn chạy xong ở máy chủ — làm mới danh sách để kiểm tra.'), { safeToRefund: false, jobId })
      }
      delay = Math.min(Math.round(delay * 1.4), 7000)
      continue
    }
    onProgress?.({ status: state.status === 'completed' ? 'completed' : state.status === 'failed' ? 'failed' : (state.phase === 'loading' ? 'validating' : 'processing'), progress: state.progress, message: state.message })
    // (v3.1.34) Gọi lại worker cả khi job đang 'processing', không chỉ
    // 'queued': worker trước có thể đã bị Vercel kill ở 60s giữa chừng
    // gọi AI (job kẹt 35% — đã xảy ra thật 02:12 ngày 02/12). Server chỉ
    // nhận lại job khi nó đã cũ hơn 70s (worker chết chắc), còn worker
    // đang chạy thì invocation này trả về ngay nên gọi thừa cũng rẻ.
    if ((state.status === 'queued' || state.status === 'processing') && Date.now() - lastInvokeAt > 20_000) {
      await sendWorker()
      lastInvokeAt = Date.now()
    }
    if (state.status === 'failed') {
      const error = new Error(state.message || 'Không thể tạo outfit. Vui lòng thử lại.')
      error.code = state.errorCode
      error.safeToRefund = true
      throw error
    }
    if (state.status === 'completed') {
      const { data, error } = await supabase
        .from('outfits')
        .select('*')
        .in('id', state.outfitIds || [])
        .eq('user_id', uid)
      if (error || !data?.length) throw Object.assign(new Error('Job hoàn tất nhưng không tải được kết quả. Vui lòng làm mới trang.'), { safeToRefund: false })
      return { outfits: mapOutfits(data), count: state.count || data.length, outfitIds: state.outfitIds, contextFallback: state.contextFallback, isJob: true, jobId }
    }
    delay = Math.min(Math.round(delay * 1.12), 5000)
  }
  throw Object.assign(new Error('Tác vụ vẫn đang chạy ở máy chủ. Hãy chờ thêm rồi làm mới danh sách; lượt chưa được hoàn vì kết quả có thể hoàn tất muộn.'), { safeToRefund: false, jobId })
}

// (v3.1.13) Resume job sau khi thoát trang/reload: poll tiếp với thời gian
// còn lại của deadline 30 phút tính từ lúc tạo job.
export const resumeOutfitJob = async (uid, jobId, userText, onProgress, signal, startedAt) => {
  const remaining = startedAt + 30 * 60_000 - Date.now()
  if (remaining <= 0) throw Object.assign(new Error('Tác vụ đã hết hạn.'), { safeToRefund: true })
  return pollOutfitJob(uid, jobId, onProgress, signal, remaining, userText)
}

export const editOutfit = async (outfitId, lockedItemIds = [], styleShift = null) => {
  try {
    // (v3.1.33) Timeout 55s thay vì 30s: server giữ AI tối đa 50s
    // (withTimeoutGuard) trong function 60s — client cắt ở 30s thì bỏ
    // lỡ kết quả server vẫn trả được ở ~40s, user chỉ thấy "đang chỉnh
    // sửa..." rồi lỗi dù server đã lưu xong phiên bản mới.
    const result = await callApi('editOutfit', { outfitId, lockedItemIds, styleShift, userApiKey: getGeminiApiKey() || undefined }, { timeout: 55_000, retry: false })
    // Backend trả outfit AI + itemImages; map về shape UI dùng.
    if (result?.outfit) result.outfit = mapOutfit({ ...result.outfit, item_images: result.outfit.itemImages || result.outfit.item_images, title: result.outfit.routeName || result.outfit.title })
    return result
  } catch (error) {
    if (error.code === 'resource-exhausted') throw new Error(error.message || 'Đã hết lượt chỉnh sửa outfit hôm nay.')
    if (error.code === 'already-exists') throw new Error('Đang có yêu cầu chỉnh sửa khác. Vui lòng chờ.')
    if (error.code === 'deadline-exceeded') throw new Error('AI mất quá nhiều thời gian. Vui lòng thử lại.')
    if (error.code === 'failed-precondition') throw new Error(error.message || 'Không còn món nào khác để thay thế.')
    throw new Error(error.message || 'Không thể chỉnh sửa outfit lúc này.')
  }
}

// (v3.1.33) Hủy tác vụ tạo outfit đang kẹt: server đánh job failed +
// nhả lock để tạo lại ngay (không chờ stale detection 5 phút).
export const cancelOutfitJob = async (jobId) => {
  try {
    return await callApi('cancelOutfitJob', { jobId }, { timeout: 15_000, retry: false })
  } catch (e) {
    // Hủy thất bại (vd. job đã xong): không chặn user tạo lại.
    return { cancelled: false, error: e?.message || 'Không hủy được tác vụ.' }
  }
}

export const getOutfitVersions = async (rootOutfitId) => {
  const { data, error } = await supabase
    .from('outfits')
    .select('*')
    .eq('root_outfit_id', rootOutfitId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return mapOutfits(data)
}

export const submitOutfitFeedback = async (outfitId, liked) => {
  try { return await callApi('submitOutfitFeedback', { outfitId, liked }, { retry: false }) }
  catch (error) { throw new Error(error.message || 'Không thể gửi đánh giá lúc này.') }
}

// (v3.1.31) Xoá outfit của mình — trước đây app chưa có nút này.
export const deleteOutfit = async (outfitId) => {
  try { return await callApi('deleteOutfit', { outfitId }, { retry: false }) }
  catch (error) { throw new Error(error.message || 'Không thể xoá outfit lúc này.') }
}

export const getOutfitFeedback = async (uid, outfitId) => {
  const { data, error } = await supabase
    .from('outfit_feedback')
    .select('*')
    .eq('user_id', uid)
    .eq('outfit_id', outfitId)
    .maybeSingle()
  if (error) { console.error('getOutfitFeedback lỗi:', error); return null }
  return data
}

export const markOutfitWorn = async (outfitId) => {
  // worn_count + 1: đọc rồi update (RLS đã chặn user khác).
  // Bản production nên dùng RPC increment để tránh race, xem README.
  const { data } = await supabase.from('outfits').select('worn_count').eq('id', outfitId).single()
  await supabase.from('outfits').update({
    worn_count: (data?.worn_count || 0) + 1,
    last_worn_at: new Date().toISOString(),
  }).eq('id', outfitId)
}

export const getOutfits = async (uid) => {
  const { data, error } = await supabase
    .from('outfits').select('*').eq('user_id', uid).order('created_at', { ascending: false })
  if (error) throw error
  return mapOutfits(data)
}

export const getFavoriteOutfits = async (uid) => {
  const { data, error } = await supabase
    .from('outfits').select('*').eq('user_id', uid).eq('is_favorite', true).order('created_at', { ascending: false })
  if (error) throw error
  return mapOutfits(data)
}

export const toggleFavorite = async (outfitId, current) => {
  // (v3.1.16) Trước đây update không kiểm tra lỗi/kết quả: nếu phiên hết hạn
  // (RLS chặn) thì UI vẫn flip ❤️ nhờ cập nhật lạc quan, chỉ khi tải lại mới
  // lộ ra là chưa lưu. Giờ throw khi lỗi để OutfitsPage kịp hoàn tác.
  const { data, error } = await supabase
    .from('outfits')
    .update({ is_favorite: !current })
    .eq('id', outfitId)
    .select('is_favorite')
    .single()
  if (error) throw error
  return data?.is_favorite ?? !current
}
