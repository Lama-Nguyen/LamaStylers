// ============================================================
// Tách nền MIỄN PHÍ, chạy ngay trên trình duyệt — @imgly/background-removal (MIT).
//
// Không server, không API key, không biến môi trường, không upload ảnh
// đi đâu: model AI chạy bằng ONNX/WebAssembly ngay trên máy người dùng.
// Model isnet_quint8 (~40MB) + WASM (~35MB) được TỰ HOST cùng app trong
// public/bg-removal/ (tải từ @imgly/background-removal-data@1.7.0, chỉ lấy
// đúng 22 chunk cần cho model isnet_quint8 + WASM CPU/GPU) rồi trình duyệt
// cache lại cho các lần sau. Lý do: tải từ staticimgly.com (mặc định của
// thư viện) thất bại cả trên trình duyệt test lẫn điện thoại thật của Tyler
// (lỗi mạng) — host cùng origin lamastyler.vercel.app thì chắc chắn tải được
// vì chính app cũng tải từ đó.
//
// FAL (trả phí) đã cắt hoàn toàn và KHÔNG dùng lại ở đây — xem
// docs/BAO-CAO-KIEM-CHUNG.md (bản v3.0.0).
//
// Thiết kế để test được trong Node: logic gọi thư viện đi qua `loader`
// (mặc định là dynamic import), test có thể inject loader giả mà
// không cần trình duyệt/WASM thật.
// ============================================================

// Model dùng: isnet_quint8 — bản nhẹ nhất (~40MB), tải lần đầu nhanh hơn
// isnet_fp16 mặc định (~80MB); chất lượng đủ cho ảnh quần áo.
export const BG_REMOVAL_MODEL = 'isnet_quint8'
// (v3.1.17) Đường dẫn tự host model + WASM — xem ghi chú đầu file.
// PHẢI là URL tuyệt đối: thư viện dùng new URL('resources.json',
// publicPath) nên đường dẫn tương đối '/bg-removal/' sẽ throw
// "Failed to construct 'URL': Invalid base URL" (lỗi thật bắt được ở
// test e2e 2026-12-01 — trước đó bản 3.1.17 dùng đường dẫn tương đối nên
// tách nền lỗi ngay trong 0,3s dù file đã host xong).
export function getBgRemovalPublicPath() {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/bg-removal/`
  }
  return '/bg-removal/'
}
export const BG_REMOVAL_PUBLIC_PATH = '/bg-removal/'
export const BG_MODEL_DOWNLOAD_NOTE =
  'Lần đầu cần tải model AI khoảng 40MB (đã host cùng app nên tải nhanh), các lần sau dùng lại từ bộ nhớ trình duyệt nên nhanh hơn nhiều.'

// Timeout toàn bộ 1 lần tách nền (tải model + suy luận). Mạng chậm vẫn có
// cơ hội tải xong model 40MB; quá thời gian thì lỗi thân thiện, giữ ảnh gốc.
// (v3.1.19) 300s thay vì 180s: lần đầu tải ~76MB trên mạng di động chậm
// có thể mất hơn 3 phút — cho thêm thời gian thay vì cắt ngang.
export const BG_REMOVAL_TIMEOUT_MS = 300_000

const FRIENDLY_ERROR =
  'Không tách được nền (máy yếu hoặc tải model lỗi). Ảnh gốc vẫn được giữ nguyên, bạn cứ thêm đồ bình thường nhé.'

// Kiểm tra trình duyệt có chạy được tách nền không (cần WebAssembly).
export function isBackgroundRemovalSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.WebAssembly === 'object' &&
    typeof window.Blob === 'function'
  )
}

// Map progress thô của thư viện thành trạng thái hiển thị cho UI.
// key 'fetch:...' = đang tải model/WASM; 'compute:...' = đang suy luận.
export function mapRemovalProgress(key, current, total) {
  const percent =
    typeof total === 'number' && total > 0
      ? Math.max(0, Math.min(100, Math.round((current / total) * 100)))
      : null
  if (typeof key === 'string' && key.startsWith('fetch:')) {
    return { phase: 'downloading', percent }
  }
  return { phase: 'processing', percent }
}

function withTimeout(promise, ms, label) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Timeout: ${label}`)
      err.name = 'TimeoutError'
      reject(err)
    }, ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function toVietnameseError(err) {
  if (err && err.name === 'TimeoutError') {
    return 'Tách nền quá lâu (quá 5 phút), có thể do mạng chậm khi tải model. Ảnh gốc vẫn được giữ nguyên, bạn cứ thêm đồ bình thường nhé.'
  }
  if (err && /network|fetch|failed to fetch|load failed/i.test(err.message || '')) {
    return 'Không tải được model tách nền (lỗi mạng). Ảnh gốc vẫn được giữ nguyên, bạn cứ thêm đồ bình thường nhé.'
  }
  return FRIENDLY_ERROR
}

// (v3.1.24) Import TĨNH thư viện thay vì dynamic import: dynamic import
// ở lúc bấm nút khiến Vite preload cả chunk CSS chính (index-*.css) và
// preload đó lỗi thoáng qua trên trình duyệt test ("Unable to preload CSS")
// làm hỏng cả lần tách nền dù file CSS vẫn tải được (200). Import tĩnh
// gộp thư viện (~82KB) vào chunk trang Tủ đồ, bấm nút là chạy ngay, không
// còn bước preload ở thời điểm bấm. Test vẫn inject loader giả qua options.
import { removeBackground as removeBackgroundLib } from '@imgly/background-removal'

const defaultLoader = () => Promise.resolve({ removeBackground: removeBackgroundLib })

// (v3.1.16) Tải trước model — giữ lại để dùng khi cần, nhưng từ v3.1.19
// KHÔNG gọi khi mở modal nữa (preload + bấm nút tải song song gây chết
// cả 2 lượt trên mạng yếu). Best-effort: lỗi thì bỏ qua.
export async function preloadBgModel() {
  if (!isBackgroundRemovalSupported()) return false
  try {
    const mod = await defaultLoader()
    if (typeof mod.preload === 'function') {
      await mod.preload({ model: BG_REMOVAL_MODEL, publicPath: getBgRemovalPublicPath() })
    }
    return true
  } catch (err) {
    console.error('[bg-removal] preload thất bại:', err?.name, err?.message)
    return false
  }
}

function isRetryableRemovalError(err) {
  // (v3.1.24) 'unable to preload css' — Vite preload chunk CSS lỗi thoáng
  // qua (mạng/proxy) thì thử lại lần 2, lúc đó file đã cache hoặc link đã có.
  return err && /network|fetch|failed to fetch|load failed|timeout|preload css/i.test(`${err.name || ''} ${err.message || ''}`)
}

// Tách nền 1 ảnh ngay trên trình duyệt. Không bao giờ throw: lỗi luôn trả
// về { success: false, error } để UI giữ ảnh gốc cho người dùng.
// options: { onProgress?: ({ phase, percent }) => void, loader?, timeoutMs? }
// (v3.1.21) Báo lỗi tách nền thật về server log (best-effort, không chặn
// tính năng): lỗi ở trình duyệt thật bị nuốt thành 1 câu chung chung nên
// không chẩn đoán được — log này cho thấy tên + thông báo lỗi thật cùng
// đặc điểm trình duyệt (WebGPU/SAB/crossOriginIsolated/số nhân CPU).
async function reportRemovalFailure(err, attempt) {
  try {
    if (typeof window === 'undefined') return
    const { callApi } = await import('./callApi.js')
    const detail = [
      `attempt=${attempt}`,
      `webgpu=${typeof navigator !== 'undefined' && 'gpu' in navigator ? 'yes' : 'no'}`,
      `sab=${typeof SharedArrayBuffer !== 'undefined' ? 'yes' : 'no'}`,
      `coi=${typeof window !== 'undefined' && window.crossOriginIsolated ? 'yes' : 'no'}`,
      `cores=${typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : '?'}`,
      `ua=${typeof navigator !== 'undefined' ? (navigator.userAgent || '').slice(0, 120) : ''}`,
    ].join(' | ')
    await callApi('logClientError', { tag: 'bg-removal', name: err?.name || '', message: err?.message || String(err), detail }, { timeout: 10_000, retry: false })
  } catch {
    // Gửi log thất bại thì bỏ qua — lỗi tách nền đã được trả về cho UI.
  }
}

// Trả về: { success: true, blob, file } | { success: false, error }
export async function removeBackgroundLocal(file, options = {}) {
  const { onProgress, loader = defaultLoader, timeoutMs = BG_REMOVAL_TIMEOUT_MS } = options

  if (!file || typeof file.arrayBuffer !== 'function') {
    return { success: false, error: 'Chưa chọn ảnh để tách nền.' }
  }
  if (!isBackgroundRemovalSupported() && typeof window !== 'undefined') {
    return {
      success: false,
      error: 'Trình duyệt này không hỗ trợ tách nền (cần WebAssembly). Ảnh gốc vẫn được giữ nguyên.',
    }
  }

  // (v3.1.16) Thử tối đa 2 lần cho lỗi mạng/tải model (lần 2 dùng lại model
  // đã cache nên nhanh hơn); lỗi suy luận khác thì dừng ngay.
  let lastErr = null
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const mod = await withTimeout(loader(), timeoutMs, 'load-library')
      if (!mod || typeof mod.removeBackground !== 'function') {
        throw new Error('Thư viện tách nền không tải được')
      }
      const blob = await withTimeout(
        mod.removeBackground(file, {
          model: BG_REMOVAL_MODEL,
          // (v3.1.17) Tự host model + WASM cùng app (public/bg-removal/) —
          // tải từ staticimgly.com thất bại trên điện thoại thật.
          publicPath: getBgRemovalPublicPath(),
          // (v3.1.20) 'cpu' thay vì 'gpu': đường WebGPU (device 'gpu' +
          // navigator.gpu có adapter) CHƯA BAO GIỜ chạy được ở trình duyệt
          // thật — test cloud 19:48-19:49 lỗi sau khi tải 100%, trong khi
          // đường CPU đã pass e2e 2 lần trên Chromium local (31-74s).
          // Nhược điểm: suy luận chạy trên main thread (proxyToWorker chỉ
          // bật ở đường GPU) nên UI có thể đứng hình trong lúc tách nền —
          // chấp nhận được cho tính năng miễn phí, tốt hơn là lỗi hẳn.
          device: 'cpu',
          output: { format: 'image/png', quality: 1 },
          progress: (key, current, total) => {
            if (typeof onProgress === 'function') {
              try {
                onProgress(mapRemovalProgress(key, current, total))
              } catch {
                // Callback progress của UI lỗi thì bỏ qua, không làm hỏng tách nền.
              }
            }
          },
        }),
        timeoutMs,
        'remove-background',
      )
      if (!blob || blob.size === 0) {
        throw new Error('Kết quả tách nền rỗng')
      }
      const baseName = (file.name || 'anh').replace(/\.[^.]+$/, '') || 'anh'
      const pngFile = new File([blob], `${baseName}-cutout.png`, { type: 'image/png' })
      return { success: true, blob, file: pngFile }
    } catch (err) {
      lastErr = err
      // (v3.1.16) Log lỗi thật để chẩn đoán (trước đây lỗi bị nuốt thành 1
      // câu chung chung nên không biết là tải model, timeout hay hết RAM).
      // (v3.1.26) Kèm stack (cắt ngắn) để biết chính xác chỗ nào throw.
      console.error('[bg-removal] thất bại (lần %d):', attempt, err?.name, err?.message, String(err?.stack || '').slice(0, 800))
      if (attempt < 2 && isRetryableRemovalError(err)) continue
      break
    }
  }
  // (v3.1.21) Báo lỗi thật về server log để chẩn đoán (best-effort).
  await reportRemovalFailure(lastErr, 2)
  return { success: false, error: toVietnameseError(lastErr) }
}

// Tên cũ (trước đây là stub báo lỗi FAL) — giữ để code cũ không crash.
// Hành vi mới: tách nền miễn phí ngay trên trình duyệt, lỗi thì giữ ảnh gốc.
export const removeBackground = removeBackgroundLocal
