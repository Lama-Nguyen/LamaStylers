// Form đăng nhập sai + nhập GiftCode sai.
// Không có backend thật → đăng nhập phải thất bại với lỗi thân thiện
// (không crash, không lộ message kỹ thuật); GiftCode sai phải báo lỗi
// thân thiện. Cả hai đều là BLOCKED (cần Supabase/API thật để pass thật).
import { test, expect } from '@playwright/test'
import { stubAuth, collectErrors, assertNoPageErrors } from './helpers.js'

test.describe('Form đăng nhập + GiftCode (không backend thật)', () => {
  test('đăng nhập sai tài khoản → lỗi thân thiện, không crash', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/')
    await page.getByPlaceholder('email@example.com').fill('khong-co-that@test.local')
    await page.getByPlaceholder('••••••••').fill('sai-mat-khau-123')
    // Nút submit là button.btn-primary (không phải tab "Đăng nhập" ở trên).
    await page.locator('button.btn-primary', { hasText: 'Đăng nhập' }).click()
    // Chờ lỗi hiển thị (đăng nhập gọi Supabase dummy → lỗi mạng / lỗi auth).
    await expect(page.locator('main')).toContainText(/không|thất bại|lỗi|mạng|tài khoản/i, { timeout: 30_000 })
    await expect(page).toHaveURL(/\/$/)
    await page.screenshot({ path: 'tests/e2e/evidence/08-login-failed.png' })
    assertNoPageErrors(errors, 'login-failed')
  })

  test('nhập GiftCode sai → báo lỗi thân thiện, không crash', async ({ page }) => {
    await stubAuth(page)
    const errors = collectErrors(page)
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Cài đặt' })).toBeVisible({ timeout: 20_000 })
    // GiftCode nằm trong mục "Nâng cấp Premium" (đóng mặc định) → mở ra trước.
    await page.getByRole('button', { name: /Nâng cấp Premium/ }).click()
    const input = page.getByPlaceholder('Nhập code tại đây...')
    await expect(input).toBeVisible()
    await input.fill('SAI-CODE-123')
    await page.getByRole('button', { name: 'Kích hoạt' }).click()
    // API /api không có ở preview (404) hoặc Supabase dummy lỗi → UI phải
    // hiện lỗi thân thiện, không crash.
    await expect(page.locator('main')).toContainText(/⚠|không|lỗi|kết nối/i, { timeout: 30_000 })
    await page.screenshot({ path: 'tests/e2e/evidence/09-giftcode-wrong.png' })
    assertNoPageErrors(errors, 'giftcode-wrong')
  })
})
