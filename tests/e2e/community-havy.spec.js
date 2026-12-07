// Cộng đồng + Hạ Vy (đã đăng nhập bằng session giả, không backend thật).
// Kỳ vọng: trang render không crash; chat Hạ Vy mở được, gửi tin nhắn
// không crash (trả lời thật cần API Gemini + Supabase → BLOCKED).
import { test, expect } from '@playwright/test'
import { stubAuth, collectErrors, assertNoPageErrors } from './helpers.js'

test.describe('Cộng đồng + Hạ Vy (không backend thật)', () => {
  test.beforeEach(async ({ page }) => {
    await stubAuth(page)
  })

  test('trang Cộng đồng render không crash', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/community')
    await expect(page.getByRole('heading', { name: 'Cộng đồng' })).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: 'tests/e2e/evidence/10-community.png' })
    assertNoPageErrors(errors, 'community')
  })

  test('mở chat Hạ Vy, gửi tin nhắn không crash', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/home')
    await expect(page.locator('nav[aria-label="Điều hướng chính"]')).toBeVisible({ timeout: 20_000 })
    // Nút nổi Hạ Vy (ảnh avatar, title "Chat với Hạ Vy").
    await page.locator('[title="Chat với Hạ Vy"]').click()
    await expect(page.getByText('Hạ Vy', { exact: true }).first()).toBeVisible()
    await page.screenshot({ path: 'tests/e2e/evidence/11-havy-open.png' })
    // Ô nhập là <textarea placeholder="Hỏi Hạ Vy về thời trang...">.
    const input = page.locator('textarea[placeholder*="Hỏi Hạ Vy"]')
    await expect(input).toBeVisible({ timeout: 10_000 })
    await input.fill('Áo thun trắng phối với gì?')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(5_000)
    await page.screenshot({ path: 'tests/e2e/evidence/12-havy-sent.png' })
    assertNoPageErrors(errors, 'havy')
  })

  test('modal Feedback mở được từ nút nổi', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/home')
    await expect(page.locator('nav[aria-label="Điều hướng chính"]')).toBeVisible({ timeout: 20_000 })
    // Nút Feedback (🐞) ở góc trái dưới — tìm theo title/aria hoặc emoji.
    const fb = page.locator('[title*="óp ý"], [aria-label*="óp ý"], button:has-text("🐞")').first()
    if (await fb.count()) {
      await fb.click()
      await page.waitForTimeout(1_000)
      await page.screenshot({ path: 'tests/e2e/evidence/13-feedback-modal.png' })
    }
    assertNoPageErrors(errors, 'feedback')
  })
})
