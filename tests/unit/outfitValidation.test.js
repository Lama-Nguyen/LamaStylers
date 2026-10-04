'use strict'
/**
 * Chạy: npm run test:unit (hoặc npx vitest run tests/unit/outfitValidation.test.js
 * để chạy riêng lẻ file này khi debug — không cần Firebase Emulator, đây là
 * unit test thuần cho hàm parse JSON không phụ thuộc Firestore/network).
 *
 * Bối cảnh (xem FIX_NOTES.md mục F1): ban đầu nghi ngờ bug ở
 * lib/outfit/resultParser.js + lib/schemas.js (stub = {parse: v=>v} không
 * validate gì). Khi viết test mới phát hiện parseOutfitResponse() ở đó
 * KHÔNG được gọi ở bất kỳ đâu — dead code, không nằm trong luồng thật.
 *
 * Luồng thật (generateOutfits.js/editOutfit.js → aiOrchestrator.js →
 * runOutfitProviderChain/runEditOutfitProviderChain) đi qua parseOutfitJson()
 * trong CHÍNH aiProviderChain.js — dùng chung bởi cả 8 hàm provider
 * (callGemini25Flash, callGemini20Flash, callGeminiFlash, callGemini25Pro,
 * callOpenRouterNemotron, callOpenRouter, callMistralMedium, callMistralLarge).
 * Đây mới là điểm hội tụ thật, đã được fix (bug #29 — xem FIX_NOTES.md).
 *
 * parseOutfitJson giờ validate: mỗi outfit phải có "items" là mảng non-empty,
 * không chỉ check outer array như trước. Test dưới đây gọi thẳng hàm thật
 * (đã export sẵn ở module.exports), không mock.
 */
const { describe, test, expect } = require('vitest')
const { parseOutfitJson, parseJson } = require('../../netlify/functions/lib/aiProviderChain')

describe('parseOutfitJson — validate response AI cho outfit generation (luồng thật)', () => {

  test('mảng outfit hợp lệ, đúng shape → parse thành công (sanity check)', () => {
    const valid = JSON.stringify([
      { items: ['item1', 'item2'], routeName: 'Đi làm' },
    ])
    const result = parseOutfitJson(valid)
    expect(result).toHaveLength(1)
    expect(result[0].items).toEqual(['item1', 'item2'])
  })

  test('mảng RỖNG → đúng là bị reject (hành vi ĐÚNG đã có, sanity check không phải bug)', () => {
    expect(() => parseOutfitJson('[]')).toThrow('Response không phải mảng outfit hợp lệ')
  })

  test('response KHÔNG PHẢI mảng (object đơn) → đúng là bị reject (hành vi ĐÚNG đã có)', () => {
    const notArray = JSON.stringify({ items: ['item1'] })
    expect(() => parseOutfitJson(notArray)).toThrow('Response không phải mảng outfit hợp lệ')
  })

  test('REGRESSION (bug #29 đã fix): outfit THIẾU field "items" bắt buộc — phải bị reject rõ ràng ngay tại đây', () => {
    const missingItems = JSON.stringify([{ routeName: 'Đi làm' }])  // không có "items"
    // Trước khi fix: không throw, result[0].items là undefined, lọt qua
    // nguyên xi tới aiOrchestrator.js (chỉ được cứu nhờ `|| []` may mắn).
    // Sau khi fix: throw ngay tại đây, kích hoạt đúng cơ chế fallback sang
    // provider tiếp theo đã có sẵn trong tryProviderList, thay vì để lỗi
    // âm thầm tạo outfit rỗng.
    expect(() => parseOutfitJson(missingItems)).toThrow(/thiếu "items" hợp lệ/)
  })

  test('REGRESSION (bug #29 đã fix): "items" SAI KIỂU (string thay vì array) — phải bị reject rõ ràng ngay tại đây, không còn TypeError xa nguồn ở aiOrchestrator.js', () => {
    const wrongType = JSON.stringify([{ items: 'item1,item2', routeName: 'Đi làm' }])
    expect(() => parseOutfitJson(wrongType)).toThrow(/thiếu "items" hợp lệ/)
  })

  test('BUG: outfit có "items" là mảng ID KHÔNG TỒN TẠI trong tủ đồ user — lọt qua, tạo outfit rỗng âm thầm', () => {
    // Đây là kịch bản AI hallucination — bịa ID không có thật. parseOutfitJson
    // không có ngữ cảnh "tủ đồ thật" nên không thể tự bắt case này (đúng giới
    // hạn thiết kế của hàm). Test KHÔNG gọi trực tiếp aiOrchestrator.js —
    // dòng dưới mô phỏng ĐÚNG logic nó đang làm (outfit.items.map(...).filter(Boolean))
    // để chứng minh hệ quả: outfit 0 item có thể lọt qua mà không throw ở đâu.
    const fakeIds = JSON.stringify([{ items: ['id-khong-ton-tai-1', 'id-khong-ton-tai-2'] }])
    const result = parseOutfitJson(fakeIds)
    expect(result[0].items).toHaveLength(2)  // parseOutfitJson pass qua bình thường

    const realWardrobeItems = [{ id: 'id-that-su-ton-tai' }]
    const simulateAiOrchestratorLine30to32 = result[0].items
      .map(id => realWardrobeItems.find(i => i.id === id))
      .filter(Boolean)
    expect(simulateAiOrchestratorLine30to32).toEqual([])  // outfit 0 item, không throw ở đâu cả
  })

  test('parseJson (hàm dùng chung, không riêng cho outfit) strip markdown code fence đúng — sanity check không phải bug', () => {
    const withFence = '```json\n[{"items":["a"]}]\n```'
    const result = parseJson(withFence)
    expect(result).toEqual([{ items: ['a'] }])
  })
})
