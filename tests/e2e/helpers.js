// ============================================================
// Helpers E2E — Lama Stylers v3.0.0
//
// Môi trường test: app được build với env GIẢ (xem tests/e2e/README.md):
//   VITE_SUPABASE_URL=https://dummy.supabase.co
//   VITE_SUPABASE_ANON_KEY=e2e-dummy-anon-key
// Supabase-js KHÔNG verify chữ ký JWT phía client, nên test có thể
// chèn 1 session giả (token tự ký, hết hạn năm 2100) vào localStorage
// để qua ProtectedRoute và test các luồng UI mà không cần project
// Supabase thật. Đây là stub CHỈ DÙNG CHO TEST — mọi API gọi về
// dummy.supabase.co đều thất bại mạng (đúng như kỳ vọng BLOCKED).
// ============================================================

export const DUMMY_SUPABASE_URL = 'https://dummy.supabase.co'
// supabase-js v2 lưu session ở key sb-<project-ref>-auth-token;
// project-ref là subdomain của URL: "dummy".
export const STORAGE_KEY = 'sb-dummy-auth-token'
export const TEST_USER_ID = 'e2e-user-0001'

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

// JWT giả: header.payload.signature — chữ ký không được verify ở client.
export function fakeAccessToken() {
  const header = { alg: 'HS256', typ: 'JWT' }
  const payload = {
    sub: TEST_USER_ID,
    email: 'e2e@test.local',
    aud: 'authenticated',
    role: 'authenticated',
    iss: 'https://dummy.supabase.co/auth/v1',
    iat: 1700000000,
    exp: 4102444800, // 2100-01-01: không hết hạn trong lúc test → không refresh mạng
  }
  return `${b64url(header)}.${b64url(payload)}.fake-signature-for-e2e-only`
}

export function fakeSessionJson() {
  return JSON.stringify({
    access_token: fakeAccessToken(),
    refresh_token: 'e2e-dummy-refresh-token',
    expires_in: 3600,
    expires_at: 4102444800,
    token_type: 'bearer',
    user: {
      id: TEST_USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'e2e@test.local',
      user_metadata: { name: 'E2E Tester' },
      app_metadata: { provider: 'email' },
      created_at: '2026-01-01T00:00:00Z',
    },
  })
}

// Chèn session giả TRƯỚC khi app load (addInitScript chạy trước mọi script).
export async function stubAuth(page) {
  await page.addInitScript(
    ({ key, session }) => {
      // Chạy trong trình duyệt: globalThis === window ở đây.
      globalThis.localStorage.setItem(key, session)
      // Bỏ qua màn onboarding để BottomNav / trang không bị che.
      globalThis.localStorage.setItem('onboarding_done_v1', '1')
      globalThis.localStorage.setItem(`onboarding_done_v1_e2e-user-0001`, '1')
    },
    { key: STORAGE_KEY, session: fakeSessionJson() },
  )
}

// Một số rejection trong app là object thô (không phải Error) —
// ví dụ notificationService `throw error` — String(obj) chỉ ra
// "[object Object]" nên stringify để còn đọc được nội dung lỗi.
function safeStringify(value) {
  try {
    const s = JSON.stringify(value)
    return s && s !== '{}' ? s : null
  } catch {
    return null
  }
}

// Thu thập lỗi trang + console error + request lỗi để ghi vào báo cáo.
export function collectErrors(page) {
  const errors = { pageErrors: [], consoleErrors: [], failedRequests: [] }
  page.on('pageerror', (err) => {
    const detail =
      err?.stack || err?.message || safeStringify(err) || String(err)
    errors.pageErrors.push(detail)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.consoleErrors.push(msg.text())
  })
  page.on('requestfailed', (req) =>
    errors.failedRequests.push(`${req.method()} ${req.url()} — ${req.failure()?.errorText || ''}`),
  )
  page.on('response', (res) => {
    if (res.status() >= 400) errors.failedRequests.push(`${res.request().method()} ${res.url()} — HTTP ${res.status()}`)
  })
  return errors
}

export function assertNoPageErrors(errors, flowName) {
  if (errors.pageErrors.length > 0) {
    throw new Error(
      `[${flowName}] Có uncaught page error:\n${errors.pageErrors.join('\n')}`,
    )
  }
}
