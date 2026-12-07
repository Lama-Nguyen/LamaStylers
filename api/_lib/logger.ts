// Logger có cấu trúc cho backend Vercel — chỉ ghi console JSON, không gửi đi đâu.
// Mọi log đi ra console dưới dạng JSON 1 dòng (level/time/module/userId/message),
// Vercel Logs thu thập sẵn; không gửi log đi đâu khác.

const _errorCounts: Map<string, { count: number; resetAt: number; endpoint: string; statusCode: number }> = new Map()

async function alertHighErrorRate(endpoint: any, statusCode: any, count: any): Promise<void> {
  const text = `🚨 High error rate: ${endpoint} (${statusCode}) — ${count} errors/hour`
  const tok = process.env.TELEGRAM_BOT_TOKEN
  const cid = process.env.TELEGRAM_CHAT_ID
  if (!tok || !cid) return
  try {
    await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cid, text }),
    })
  } catch (e: any) {
    console.error('[logger] alertHighErrorRate thất bại:', e.message)
  }
}

function log(level: any, module: any, userId: any, message: any, extra: any = {}): any {
  const { _skipLogger, ...cleanExtra } = extra || {}
  const entry = { timestamp: new Date().toISOString(), level, module, userId: userId || 'system', message, ...cleanExtra }
  if (level === 'error') console.error(JSON.stringify(entry))
  else if (level === 'warn') console.warn(JSON.stringify(entry))
  else console.log(JSON.stringify(entry))
  return entry
}

const logInfo = (m: any, u: any, msg: any, ex: any = {}): any => log('info', m, u, msg, ex)
const logWarn = (m: any, u: any, msg: any, ex: any = {}): any => log('warn', m, u, msg, ex)
const logError = (m: any, u: any, msg: any, ex: any = {}): any => log('error', m, u, msg, ex)

function logAPIError(endpoint: any, statusCode: any, error: any, userId: any, extra: any = {}): void {
  logError('api', userId, `${endpoint} → ${statusCode}`, { endpoint, statusCode, error: (error as any)?.message, ...extra })
  // Đếm lỗi in-memory (per-instance, best-effort) để cảnh báo Telegram khi
  // 1 endpoint lỗi dồn > 3 lần/giờ — thay cho alert của hệ thống báo lỗi cũ.
  try {
    const key = `${endpoint}_${statusCode}`
    const now = Date.now()
    const entry = _errorCounts.get(key)
    const count = entry && now <= entry.resetAt ? entry.count + 1 : 1
    _errorCounts.set(key, {
      count,
      resetAt: entry && now <= entry.resetAt ? entry.resetAt : now + 3600_000,
      endpoint,
      statusCode,
    })
    if (count > 3) {
      alertHighErrorRate(endpoint, statusCode, count).catch((e: any) =>
        console.error('[logger] alertHighErrorRate thất bại:', e.message)
      )
    }
  } catch (e: any) {
    console.error('[logger] logAPIError counter thất bại:', e.message)
  }
}

export { log, logInfo, logWarn, logError, logAPIError }
