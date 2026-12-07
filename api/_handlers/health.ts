import { supabase } from '../_lib/supabaseAdmin.js';

const REQUIRED_ENV = [
  'GEMINI_API_KEY',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
  'ALLOWED_ORIGINS',
  // SUPABASE_ANON_KEY (v3.1.8): withAuth verify JWT bằng anon client — thiếu
  // key này thì mọi API cần đăng nhập đều 401 dù user mới đăng nhập xong.
  // Trước v3.1.8 key này không được kiểm tra nên lỗi bị giấu.
  'SUPABASE_ANON_KEY',
]

// SePay webhook chấp nhận HMAC (SEPAY_WEBHOOK_SECRET) HOẶC API Key (SEPAY_API_KEY)
// — chỉ cần 1 trong 2, nên không đưa vào REQUIRED_ENV cứng.
const SEPAY_AUTH_ENV = ['SEPAY_WEBHOOK_SECRET', 'SEPAY_API_KEY']

const OPTIONAL_ENV = [
  'OPENROUTER_API_KEY',
  'XTROUTER_API_KEY',
  'CLEANUP_SECRET',
  'TELEGRAM_BOT_TOKEN',
]

async function checkSupabase() {
  // Không lộ tên env var trong response — chỉ báo config chưa đủ.
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, error: 'Supabase server config not set' }
  }

  const t = Date.now()
  try {
    // supabaseAdmin không throw lúc import khi thiếu env (dùng placeholder),
    // health phải trả degraded chứ không được crash.
    
    const { error } = await supabase.from('profiles').select('id').limit(1)
    if (error) return { ok: false, error: 'Supabase query failed', latencyMs: Date.now() - t }
    return { ok: true, latencyMs: Date.now() - t }
  } catch (e: any) {
    return { ok: false, error: e.message, latencyMs: Date.now() - t }
  }
}

async function checkGemini() {
  const key = process.env.GEMINI_API_KEY
  if (!key) return { ok: false, error: 'GEMINI_API_KEY not set' }

  const t = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3_000)

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${key}&pageSize=1`,
      { signal: controller.signal }
    )
    clearTimeout(timer)
    if (res.status === 400 || res.status === 403)
      return { ok: false, error: `API key invalid (${res.status})`, latencyMs: Date.now() - t }
    if (res.status === 429)
      return { ok: true, warning: 'quota_exceeded', latencyMs: Date.now() - t }
    return { ok: res.ok, latencyMs: Date.now() - t }
  } catch (e: any) {
    clearTimeout(timer)
    const isTimeout = e.name === 'AbortError'
    return { ok: false, error: isTimeout ? 'timeout_3s' : e.message, latencyMs: Date.now() - t }
  }
}

const handler = async (req: any, res: any) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method === 'OPTIONS') return res.status(204).end()

  const missing  = REQUIRED_ENV.filter((k: any) => !process.env[k])
  if (!SEPAY_AUTH_ENV.some((k: any) => process.env[k])) missing.push('SEPAY_WEBHOOK_SECRET|SEPAY_API_KEY')
  const optional = OPTIONAL_ENV.filter((k: any) =>  process.env[k])

  const checks: any = {
    env: { ok: missing.length === 0, missing, optional_present: optional },
  }

  const [supabaseResult, geminiResult] = await Promise.allSettled([
    checkSupabase(),
    checkGemini(),
  ])

  checks.supabase = supabaseResult.status === 'fulfilled'
    ? supabaseResult.value
    : { ok: false, error: supabaseResult.reason?.message }

  checks.gemini = geminiResult.status === 'fulfilled'
    ? geminiResult.value
    : { ok: false, error: geminiResult.reason?.message }

  const overallOk = checks.env.ok && checks.supabase.ok && checks.gemini.ok

  // Alert Telegram khi health degraded (silent-fail, không block response)
  if (!overallOk) {
    const tok = process.env.TELEGRAM_BOT_TOKEN
    const cid = process.env.TELEGRAM_CHAT_ID
    if (tok && cid) {
      const failedChecks = Object.entries(checks)
        .filter(([, v]: any) => !v.ok)
        .map(([k, v]: any) => `• ${k}: ${v.error || v.missing?.join(', ') || 'failed'}`)
        .join('\n')
      const text = `🚨 [Lama Stylers] Health degraded\n${failedChecks}`
      fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cid, text }),
      }).catch((e: any) => console.error('[health] Telegram alert failed:', e.message))
    }
  }

  return res.status(overallOk ? 200 : 503).json({
    status:    overallOk ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    checks,
  })
}


export default handler
