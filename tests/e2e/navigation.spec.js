// Điều hướng 6 tab BottomNav (đã đăng nhập bằng session giả).
// Kỳ vọng: mỗi tab chuyển đúng URL, trang render không crash.
// Backend thật không có → nội dung trang có thể là trạng thái trống/lỗi
// thân thiện; test chỉ khẳng định "không crash + điều hướng đúng".
import { test, expect } from '@playwright/test'
import { stubAuth, collectErrors, assertNoPageErrors } from './helpers.js'

const TABS = [
  { label: 'Trang chủ', path: '/home', marker: /Xin chào/ },
  { label: 'Tủ đồ', path: '/wardrobe', marker: /Tủ Đồ Của Tôi/ },
  { label: 'Phối đồ', path: '/outfits', marker: /Phối đồ AI/ },
  { label: 'Cộng đồng', path: '/community', marker: /Cộng đồng/ },
  { label: 'Thông báo', path: '/notifications', marker: /Thông báo/ },
  { label: 'Cài đặt', path: '/settings', marker: /Cài đặt/ },
]

test.describe('BottomNav — 6 tab', () => {
  test.beforeEach(async ({ page }) => {
    await stubAuth(page)
  })

  for (const tab of TABS) {
    test(`tab "${tab.label}" → ${tab.path}`, async ({ page }) => {
      const errors = collectErrors(page)
      await page.goto('/home')
      await expect(page.locator('nav[aria-label="Điều hướng chính"]')).toBeVisible({ timeout: 20_000 })
      await page.locator('nav[aria-label="Điều hướng chính"] button', { hasText: tab.label }).click()
      await expect(page).toHaveURL(new RegExp(`${tab.path.replace('/', '\\/')}$`))
      await expect(page.locator('main')).toContainText(tab.marker, { timeout: 20_000 })
      await page.screenshot({
        path: `tests/e2e/evidence/02-nav-${tab.path.replace('/', '')}.png`,
      })
      assertNoPageErrors(errors, `nav-${tab.path}`)
    })
  }

  test('đủ 6 tab trên BottomNav', async ({ page }) => {
    await page.goto('/home')
    const nav = page.locator('nav[aria-label="Điều hướng chính"]')
    await expect(nav).toBeVisible({ timeout: 20_000 })
    await expect(nav.locator('button')).toHaveCount(6)
    for (const tab of TABS) {
      await expect(nav.locator('button', { hasText: tab.label })).toHaveCount(1)
    }
  })
})
