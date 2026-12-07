function assertCompleteText(text: any, provider: any) {
  const trimmed = String(text || '').trim()
  if (!trimmed) {
    const error: any = new Error(`${provider} returned an empty response`)
    error.code = 'incomplete_response'
    throw error
  }
  // (v3.1.12) Nới lỏng lần 2: bản v3.1.11 chỉ chấp nhận câu kết bằng dấu
  // chấm hoặc emoticon — nhưng câu trả lời LIỆT KÊ (vd "Tủ đồ tôi có gì")
  // thường kết bằng tên món, không có dấu chấm ("- Hoodie Hồng") nên vẫn bị
  // ném 'incomplete_response' (log live 01/12/2026 14:15: lite fail đúng ở
  // câu hỏi tủ đồ, trong khi câu chào đã chạy được). Cắt ngắn do hết token
  // đã có guard MAX_TOKENS riêng ở caller; ở đây chỉ loại dấu hiệu dở dang
  // rõ ràng: kết bằng dấu phẩy/hai chấm/liên từ, hoặc toàn bộ chỉ là mệnh
  // đề phụ thuộc mở đầu bằng Để/Khi/Nếu/Vì... mà không có mệnh đề chính
  // (vd "Để chọn đồ phù hợp với thời tiết" — ca test trong havyResponse).
  const core = trimmed
    .replace(/(\([^()]*\)|\[[^[\]]*\]|<[^<>]*>)\s*$/u, '')
    .replace(/[\s\p{Extended_Pictographic}\uFE0F\u200D\p{Emoji_Modifier}"'»”’)\]]+$/gu, '')
    .trim()
  const dangling = /[,，:：;；]$|(\b(và|là|thì|mà|nhưng|để|với|của|khi|nếu|vì|nên)\s*)$/iu.test(core)
  const subordinateOnly = /^(để|khi|nếu|vì|nhờ|bằng cách|sau khi|trước khi|trong khi|mặc dù)(\s|$)/iu.test(core)
    && !/[.!?。！？…]/u.test(core)
  if (dangling || subordinateOnly || core.length < 2) {
    const error: any = new Error(`${provider} returned an unfinished sentence`)
    error.code = 'incomplete_response'
    throw error
  }
  return trimmed
}

function getGeminiChatText(response: any) {
  const candidate = response?.candidates?.[0]
  if (candidate?.finishReason === 'MAX_TOKENS') {
    const error: any = new Error('Gemini chat response reached the output-token limit')
    error.code = 'incomplete_response'
    throw error
  }
  const text = candidate?.content?.parts?.map((part: any) => part.text || '').join('') || ''
  if (!text) throw new Error('Gemini chat response was empty')
  return assertCompleteText(text, 'Gemini')
}

function getOpenRouterChatText(response: any) {
  const choice = response?.choices?.[0]
  if (choice?.finish_reason === 'length') {
    const error: any = new Error('OpenRouter chat response reached the output-token limit')
    error.code = 'incomplete_response'
    throw error
  }
  const text = typeof choice?.message?.content === 'string' ? choice.message.content : ''
  if (!text) throw new Error('OpenRouter chat response was empty')
  return assertCompleteText(text, 'OpenRouter')
}

export { assertCompleteText, getGeminiChatText, getOpenRouterChatText };
