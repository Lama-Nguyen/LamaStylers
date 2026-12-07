export function getColorString(color) {
  if (!color) return ''
  if (typeof color === 'string') return color
  if (typeof color === 'object') return color.primary || color.secondary || ''
  return String(color)
}
