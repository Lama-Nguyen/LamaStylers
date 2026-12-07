// App load (chưa đăng nhập) — không cần backend thật.
// Kỳ vọng: AuthPage hiển thị, không uncaught error, /home redirect về /.
import { test, expect } from '@playwright/test'
import { collectErrors, assertNoPageErrors } from './helpers.js'

test.describe('App load — chưa đăng nhập', () => {
  test('load / hiển thị trang đăng nhập, không crash', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Lama Stylers' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Đăng nhập' }).first()).toBeVisible()
    await expect(page.getByPlaceholder('email@example.com')).toBeVisible()
    await expect(page.getByText('Đăng nhập với Google')).toBeVisible()
    await page.screenshot({ path: 'tests/e2e/evidence/01-auth-page.png' })
    assertNoPageErrors(errors, 'app-load')
  })

  test('/home khi chưa đăng nhập redirect về trang đăng nhập', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/home')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'Lama Stylers' })).toBeVisible()
    assertNoPageErrors(errors, 'redirect-unauth')
  })

  test('trang chính sách công khai mở được không cần đăng nhập', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/privacy-policy')
    await expect(page.locator('main')).toBeVisible()
    assertNoPageErrors(errors, 'privacy-policy')
  })
})
