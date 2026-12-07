// havyEmote.js — Hạ Vy emotion images by kaomoji in her reply.
// Pure helper (no services): the chat component reads the kaomoji Hạ Vy
// emits and shows the matching emotion image. First match in map order wins.
// v3.1.43: added 'reading' — Hạ Vy reading a newspaper, used when she
// suggests information (e.g. an outfit is missing an item).
export const EMOTE_MAP = {
  '<(`^´)>': '/havy_happy.png',
  '(;＞_＜;)': '/havy_panic.png',
  '[~_~]': '/havy_thinking.png',
  '[(￣3￣)]': '/havy_love.png',
  '(  -_・)?': '/havy_confused.png',
  '(;-ω-)ノ': '/havy_love.png',
  '(。-ω-)zzz': '/havy_thinking.png',
  '(・_・)ノ': '/havy_reading.png',
}

export function detectEmote(content) {
  if (!content || typeof content !== 'string') return null
  for (const [icon, img] of Object.entries(EMOTE_MAP)) {
    if (content.includes(icon)) return img
  }
  return null
}
