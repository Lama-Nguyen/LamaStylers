// TÁCH NỀN TRÊN TRÌNH DUYỆT THẬT — luồng quan trọng nhất.
// Dùng ảnh mẫu havy_happy.png (348x440 PNG, nhân vật trên nền).
// Kỳ vọng: bấm "Tách nền (miễn phí)" → tải model (~44MB, chunk) + WASM
// → badge "Đã tách nền" → bấm "Giữ ảnh gốc" hoàn tác về ảnh gốc.
// Timeout tối đa 180s như code (BG_REMOVAL_TIMEOUT_MS); test cho 300s.
//
// (v3.1.17+) Model + WASM tự host cùng app (public/bg-removal/) nên test
// chạy được cả trong sandbox (mọi thứ đều localhost). Lỗi thật được ghi
// vào tests/e2e/evidence/bg-removal-timings.json (consoleErrors).
import { test, expect } from '@playwright/test'
import { stubAuth, collectErrors, assertNoPageErrors } from './helpers.js'
import path from 'node:path'
import fs from 'node:fs'

const FIXTURE = path.resolve(process.cwd(), 'tests/e2e/fixtures/havy_happy.png')
const EVIDENCE = path.resolve(process.cwd(), 'tests/e2e/evidence')

test.describe('Tách nền trên trình duyệt thật', () => {
  test.setTimeout(300_000)

  test('tách nền havy_happy.png rồi hoàn tác về ảnh gốc', async ({ page }) => {
    await stubAuth(page)
    const errors = collectErrors(page)
    const timings = {
      startedAt: new Date().toISOString(),
      steps: {},
      network: { staticimglyRequests: [], failedRequests: [] },
    }
    const t0 = Date.now()
    const mark = (key, extra) => {
      timings.steps[key] = { at: new Date().toISOString(), elapsedMs: Date.now() - t0, ...(extra || {}) }
    }
    page.on('request', (req) => {
      if (req.url().includes('staticimgly')) timings.network.staticimglyRequests.push(req.url())
    })
    page.on('requestfailed', (req) => {
      if (req.url().includes('staticimgly')) {
        timings.network.failedRequests.push(`${req.url()} — ${req.failure()?.errorText || ''}`)
      }
    })

    const finish = () => {
      timings.finishedAt = new Date().toISOString()
      timings.totalMs = Date.now() - t0
      timings.errors = errors
      fs.mkdirSync(EVIDENCE, { recursive: true })
      fs.writeFileSync(
        path.join(EVIDENCE, 'bg-removal-timings.json'),
        JSON.stringify(timings, null, 2),
      )
    }

    await page.goto('/wardrobe')
    await expect(page.getByRole('heading', { name: /Tủ Đồ Của Tôi/ })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /Thêm Món Đồ/ }).first().click()
    await expect(page.getByRole('heading', { name: 'Thêm món đồ' })).toBeVisible()
    await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles(FIXTURE)
    const bgBtn = page.getByRole('button', { name: /Tách nền \(miễn phí\)/ })
    await expect(bgBtn).toBeVisible({ timeout: 20_000 })
    mark('modal-ready-with-image')

    await bgBtn.click()
    mark('clicked-remove-background')

    const doneBadge = page.getByText('✂️ Đã tách nền')
    const errorText = page.getByText(/Không tải được model|Không tách được nền/)
    const outcome = await Promise.race([
      doneBadge.waitFor({ timeout: 200_000 }).then(() => 'done'),
      errorText.waitFor({ timeout: 200_000 }).then(() => 'error'),
    ]).catch(() => 'timeout')

    if (outcome === 'error') {
      mark('friendly-error-shown', { error: await errorText.first().innerText().catch(() => '') })
      // Nhánh lỗi của app phải giữ ảnh gốc + có nút thử lại.
      await expect(page.getByRole('button', { name: 'Thử tách nền lại' })).toBeVisible()
      await expect(page.locator('img[src^="blob:"]')).toBeVisible()
      await page.screenshot({ path: 'tests/e2e/evidence/06-bg-error-network.png' })
      finish()
      assertNoPageErrors(errors, 'background-removal')
      // (v3.1.17+) Model + WASM đã tự host cùng app (public/bg-removal/),
      // không còn phụ thuộc staticimgly.com — lỗi thật nằm trong
      // tests/e2e/evidence/bg-removal-timings.json (errors.consoleErrors,
      // dòng "[bg-removal] thất bại..."), không được đoán là lỗi mạng sandbox.
      throw new Error(
        '[FAIL] Tách nền lỗi (xem tests/e2e/evidence/bg-removal-timings.json — ' +
          'errors.consoleErrors có lỗi thật). Nhánh lỗi của app đã kiểm chứng OK ' +
          '(báo lỗi thân thiện, giữ ảnh gốc, có nút thử lại). ' +
          'Happy path (tách nền thật) CHƯA kiểm chứng được.',
      )
    }

    if (outcome === 'timeout') {
      mark('timeout-waiting-result')
      await page.screenshot({ path: 'tests/e2e/evidence/06-bg-timeout.png' })
      finish()
      throw new Error('[FAIL] Quá 200s vẫn chưa có badge "Đã tách nền" cũng không có lỗi — xem screenshot 06-bg-timeout.png')
    }

    // outcome === 'done': happy path.
    mark('done-badge-visible')
    await expect(page.getByRole('button', { name: /Giữ ảnh gốc/ })).toBeVisible()
    await page.screenshot({ path: 'tests/e2e/evidence/06-bg-removed.png' })

    await page.getByRole('button', { name: /Giữ ảnh gốc/ }).click()
    await expect(page.getByRole('button', { name: /Tách nền \(miễn phí\)/ })).toBeVisible({ timeout: 10_000 })
    await expect(doneBadge).toHaveCount(0)
    mark('restored-original')
    await page.screenshot({ path: 'tests/e2e/evidence/07-bg-restored.png' })

    finish()
    assertNoPageErrors(errors, 'background-removal')
  })
})
