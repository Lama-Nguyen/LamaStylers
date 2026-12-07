// axe-core trên các trang chính (chưa đăng nhập: AuthPage; đã đăng nhập
// bằng session giả: Home, Wardrobe, Settings).
// Chạy kèm bộ E2E; nếu có lỗi critical/serious thì test FAIL với danh sách thật.
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { stubAuth } from './helpers.js'

test.describe('axe-core — accessibility', () => {
  test('AuthPage: không có lỗi critical/serious', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Lama Stylers' })).toBeVisible()
    const results = await new AxeBuilder({ page }).analyze()
    const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
  })

  test('Home (đã login giả): không có lỗi critical/serious', async ({ page }) => {
    await stubAuth(page)
    await page.goto('/home')
    await expect(page.locator('nav[aria-label="Điều hướng chính"]')).toBeVisible({ timeout: 20_000 })
    const results = await new AxeBuilder({ page }).analyze()
    const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
  })

  test('Wardrobe (đã login giả): không có lỗi critical/serious', async ({ page }) => {
    await stubAuth(page)
    await page.goto('/wardrobe')
    await expect(page.getByRole('heading', { name: /Tủ Đồ Của Tôi/ })).toBeVisible({ timeout: 20_000 })
    const results = await new AxeBuilder({ page }).analyze()
    const bad = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
  })
})
