const TIMEOUT_MS = 50_000

const DEFAULT_MSG = 'AI mất quá nhiều thời gian xử lý. Vui lòng thử lại sau ít phút.'

class TimeoutError extends Error {
  code: string
  constructor(message: any = DEFAULT_MSG) {
    super(message)
    this.name = 'TimeoutError'
    this.code = 'deadline-exceeded'
  }
}

/**
 * Wrap một async function trong race với deadline ms.
 * Dùng ở mọi serverless function gọi AI để tránh bị cắt request (timeout nền tảng).
 *
 * Vercel: maxDuration 60s trên Pro/Fluid — guard 50s để còn thời gian
 * ghi quota + serialize lỗi về client trước khi platform kill function.
 * LƯU Ý: Vercel Hobby vẫn cắt cứng ở 10s; muốn 50-60s thật sự thì site
 * phải chạy Pro (hoặc Fluid compute). Trên Hobby, guard này chỉ có tác
 * dụng khi platform cho phép chạy lâu hơn 10s.
 *
 * @param {() => Promise<T>} fn  async function cần guard
 * @param {number}           ms  timeout ms, mặc định 50000 (Vercel Pro, maxDuration 60s)
 * @param {string}           msg message tiếng Việt khi timeout
 * @returns {Promise<T>}
 * @throws {TimeoutError}        với code 'deadline-exceeded'
 *
 * @example
 * const text = await withTimeoutGuard(
 *   () => model.generateContent(prompt),
 *   50_000,
 *   'AI mất quá nhiều thời gian. Thử lại sau nhé!'
 * )
 */
function withTimeoutGuard<T>(fn: () => Promise<T>, ms: any = TIMEOUT_MS, msg: any = DEFAULT_MSG): Promise<T> {
  let timer: any
  const timeout = new Promise((_: any, reject: any) => {
    timer = setTimeout(() => reject(new TimeoutError(msg)), ms)
  })
  return Promise.race([
    Promise.resolve().then(fn).finally(() => clearTimeout(timer)),
    timeout,
  ]) as Promise<T>
}

export { withTimeoutGuard, TimeoutError, TIMEOUT_MS };
