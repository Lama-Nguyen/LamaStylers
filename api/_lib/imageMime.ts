const SUPPORTED_MIME_TYPES = new Set([
  'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp',
])

function detectMimeType(imageInput: any) {
  if (typeof imageInput !== 'string') {
    return { mimeType: 'image/jpeg', isDetected: false }
  }

  const dataUriMatch = imageInput.match(
    /^data:([a-zA-Z0-9][a-zA-Z0-9!#$&\-^_]+\/[a-zA-Z0-9][a-zA-Z0-9!#$&\-^_.+]+);base64,/i
  )
  if (!dataUriMatch) return { mimeType: 'image/jpeg', isDetected: false }

  const detected = dataUriMatch[1].toLowerCase()
  const normalized = detected === 'image/jpg' ? 'image/jpeg' : detected
  if (SUPPORTED_MIME_TYPES.has(normalized)) {
    return { mimeType: normalized, isDetected: true }
  }
  return { mimeType: 'image/jpeg', isDetected: false }
}

export { detectMimeType };
