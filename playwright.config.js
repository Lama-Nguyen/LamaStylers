// ============================================================
// Playwright E2E — Lama Stylers v3.0.0 (Vercel + Supabase + Weaviate)
//
// Chạy với webServer là `vite preview` (đã build trước bằng env giả
// VITE_SUPABASE_URL=https://dummy.supabase.co, xem tests/e2e/README.md).
// Các luồng cần backend thật (đăng nhập, lưu đồ, AI, Hạ Vy, cộng đồng)
// được test ở mức "không crash + báo lỗi thân thiện" và ghi BLOCKED
// trong docs/BAO-CAO-E2E.md — KHÔNG giả vờ pass.
// ============================================================
import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'tests/e2e/report', open: 'never' }]],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      // Chú ý: devices['iPhone 13'] mặc định dùng WebKit (Safari) — sandbox
      // chỉ có Chromium nên ép browserName chromium, giữ viewport mobile.
      use: {
        browserName: 'chromium',
        viewport: { width: 375, height: 667 },
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
