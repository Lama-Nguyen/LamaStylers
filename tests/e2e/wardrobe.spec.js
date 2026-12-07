// Tủ đồ + modal thêm đồ (đã đăng nhập bằng session giả).
// Kỳ vọng: trang Tủ đồ render (trạng thái trống/lỗi thân thiện vì không có
// backend), mở được modal "Thêm món đồ", upload ảnh mẫu xong thấy nút
// "Tách nền (miễn phí)".
import { test, expect } from '@playwright/test'
import { stubAuth, collectErrors, assertNoPageErrors } from './helpers.js'
import path from 'node:path'

const FIXTURE = path.resolve(process.cwd(), 'tests/e2e/fixtures/havy_happy.png')

test.describe('Tủ đồ — modal thêm đồ', () => {
  test.beforeEach(async ({ page }) => {
    await stubAuth(page)
  })

  test('trang Tủ đồ render, mở modal thêm đồ, upload ảnh mẫu', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/wardrobe')
    await expect(page.getByRole('heading', { name: /Tủ Đồ Của Tôi/ })).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: 'tests/e2e/evidence/03-wardrobe-empty.png' })

    await page.getByRole('button', { name: /Thêm Món Đồ/ }).first().click()
    await expect(page.getByRole('heading', { name: 'Thêm món đồ' })).toBeVisible()
    await page.screenshot({ path: 'tests/e2e/evidence/04-add-modal-source.png' })

    // Chọn ảnh từ thư viện (input file ẩn trong modal).
    await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles(FIXTURE)
    // Sau khi chọn ảnh, modal chuyển sang bước ANALYZE, có preview + nút tách nền.
    await expect(page.getByRole('button', { name: /Tách nền \(miễn phí\)/ })).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('img[src^="blob:"]')).toBeVisible()
    await page.screenshot({ path: 'tests/e2e/evidence/05-add-modal-analyze.png' })
    assertNoPageErrors(errors, 'wardrobe-add-modal')
  })
})
