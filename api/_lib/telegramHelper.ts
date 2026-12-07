import * as https from 'node:https';

// Telegram parse_mode: 'HTML' chỉ hiểu đúng 1 tập con hẹp thẻ HTML — bất kỳ
// & < > nào trong text (kể cả không có ý định làm thẻ, ví dụ user gõ "nút
// này < nút kia") đều cần escape thành entity, nếu không Telegram có thể
// parse nhầm hoặc REJECT TOÀN BỘ message. sanitizeText() có sẵn trong
// inputSanitizer.js KHÔNG đủ cho việc này — regex của nó (<[^>]*>/g) chỉ xóa
// cặp ngoặc nhọn HOÀN CHỈNH, bỏ sót dấu < đơn lẻ không đóng. Escape entity là
// cách chuẩn, triệt để hơn.
function escapeTelegramHtml(text: any) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function sendTelegramMessage(botToken: any, chatId: any, text: any) {
  return new Promise((resolve: any, reject: any) => {
    const body = JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    })

    const options = {
      hostname: 'api.telegram.org',
      port: 443,
      path: `/bot${botToken}/sendMessage`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    }

    const req = https.request(options, (res: any) => {
      let data = ''
      res.on('data', (chunk: any) => { data += chunk })
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data)
          if (!parsed.ok) {
            reject(new Error(`Telegram API error: ${parsed.description || 'Unknown error'}`))
          } else {
            resolve(parsed)
          }
        } catch {
          reject(new Error('Telegram response parse error'))
        }
      })
    })

    req.on('error', reject)
    req.setTimeout(8000, () => { req.destroy(); reject(new Error('Telegram request timeout')) })
    req.write(body)
    req.end()
  })
}

export { escapeTelegramHtml, sendTelegramMessage };
