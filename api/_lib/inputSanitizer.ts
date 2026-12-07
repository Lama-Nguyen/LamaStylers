function sanitizeText(text: any, maxLength: any = 500) {
  if (typeof text !== 'string') return ''

  let s = text.replace(/<[^>]*>/g, '').trim()
  if (s.length > maxLength) s = s.slice(0, maxLength)
  return s
}

function validateEmail(email: any) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function validateUrl(url: any, allowedProtocols: any = ['https']) {
  try {
    const p = new URL(url)
    return allowedProtocols.includes(p.protocol.replace(':', ''))
  } catch { return false }
}

const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype']
const MAX_SANITIZE_DEPTH = 20

// Trước đây chỉ xóa __proto__/constructor/prototype ở CẤP ĐỘ TOP-LEVEL của
// object — comment ở withAuth.js khẳng định đây là "guard áp dụng tập trung
// cho MỌI handler" nhưng thực chất chỉ đúng với payload phẳng. Payload lồng
// nhau (ví dụ { data: { items: [{ "__proto__": {...} }] } } — hoàn toàn thực
// tế với các handler nhận mảng object phức tạp như generateStyleInsight.js's
// items/outfits) vẫn lọt qua nguyên vẹn vì hàm không đi sâu vào nested
// object/array. Giờ đệ quy vào cả object lẫn array, giới hạn độ sâu để
// tránh payload cố tình lồng cực sâu gây stack overflow.
function sanitizeObject(obj: any, depth: any = 0) {
  if (!obj || typeof obj !== 'object') return obj
  if (depth >= MAX_SANITIZE_DEPTH) return obj

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      obj[i] = sanitizeObject(obj[i], depth + 1)
    }
    return obj
  }

  for (const key of DANGEROUS_KEYS) delete obj[key]
  for (const key of Object.keys(obj)) {
    obj[key] = sanitizeObject(obj[key], depth + 1)
  }
  return obj
}

export { sanitizeText, validateEmail, validateUrl, sanitizeObject };
