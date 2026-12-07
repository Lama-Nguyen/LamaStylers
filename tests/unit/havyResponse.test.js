import { describe, expect, it } from 'vitest'
import {  getGeminiChatText, getOpenRouterChatText  } from '../../api/_lib/havyResponse.ts'

describe('Hạ Vy provider response completion', () => {
  it('returns complete Gemini text and joins all text parts', () => {
    expect(getGeminiChatText({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Xin ' }, { text: 'chào.' }] } }] }))
      .toBe('Xin chào.')
  })

  it('rejects a response marked STOP when the text still ends in an unfinished clause', () => {
    expect(() => getGeminiChatText({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Để chọn đồ phù hợp với thời tiết' }] } }] }))
      .toThrowError(expect.objectContaining({ code: 'incomplete_response' }))
  })

  it('rejects Gemini output truncated by MAX_TOKENS', () => {
    expect(() => getGeminiChatText({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'câu đang dở' }] } }] }))
      .toThrowError(expect.objectContaining({ code: 'incomplete_response' }))
  })

  it('rejects OpenRouter output truncated by length', () => {
    expect(() => getOpenRouterChatText({ choices: [{ finish_reason: 'length', message: { content: 'câu đang dở' } }] }))
      .toThrowError(expect.objectContaining({ code: 'incomplete_response' }))
  })

  it('returns complete OpenRouter text', () => {
    expect(getOpenRouterChatText({ choices: [{ finish_reason: 'stop', message: { content: 'Hoàn chỉnh.' } }] }))
      .toBe('Hoàn chỉnh.')
  })

  it('accepts OpenRouter text that is a complete sentence without sentence-ending punctuation', () => {
    // (v3.1.12) Câu hoàn chỉnh không dấu chấm vẫn được chấp nhận — bản cũ
    // ném lỗi làm hỏng cả câu trả lời liệt kê tủ đồ (log live 01/12/2026).
    expect(getOpenRouterChatText({ choices: [{ finish_reason: 'stop', message: { content: 'Mình sẽ gợi ý trang phục cho bạn' } }] }))
      .toBe('Mình sẽ gợi ý trang phục cho bạn')
  })

  it('accepts a wardrobe list ending with an item name and no punctuation', () => {
    expect(getOpenRouterChatText({ choices: [{ finish_reason: 'stop', message: { content: 'Tủ đồ của bạn có 3 món đồ:\n- Hoodie Hồng\n- Áo thun Xanh navy' } }] }))
      .toBe('Tủ đồ của bạn có 3 món đồ:\n- Hoodie Hồng\n- Áo thun Xanh navy')
  })

  it('accepts a reply ending with a HaVy emoticon', () => {
    expect(getGeminiChatText({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Chào bạn! Mình là Hạ Vy (;＞_＜;)' }] } }] }))
      .toBe('Chào bạn! Mình là Hạ Vy (;＞_＜;)')
  })
})
