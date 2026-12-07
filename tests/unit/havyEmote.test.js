import { describe, expect, it } from 'vitest'
import { EMOTE_MAP, detectEmote } from '../../src/lib/havyEmote.js'

describe('Hạ Vy emotion by kaomoji', () => {
  it('maps the reading kaomoji to the newspaper emotion', () => {
    expect(EMOTE_MAP['(・_・)ノ']).toBe('/havy_reading.png')
    expect(detectEmote('Outfit này còn thiếu một chiếc thắt lưng nữa (・_・)ノ'))
      .toBe('/havy_reading.png')
  })

  it('keeps the existing mappings', () => {
    expect(detectEmote('Chào bạn <(`^´)>')).toBe('/havy_happy.png')
    expect(detectEmote('Ối (;＞_＜;)')).toBe('/havy_panic.png')
    expect(detectEmote('Để mình nghĩ [~_~]')).toBe('/havy_thinking.png')
    expect(detectEmote('Yêu quá [(￣3￣)]')).toBe('/havy_love.png')
    expect(detectEmote('Hửm (  -_・)?')).toBe('/havy_confused.png')
  })

  it('returns null when no kaomoji matches', () => {
    expect(detectEmote('Chào bạn, hôm nay mặc gì?')).toBeNull()
    expect(detectEmote('')).toBeNull()
    expect(detectEmote(null)).toBeNull()
  })

  it('first match in map order wins', () => {
    expect(detectEmote('<(`^´)> (・_・)ノ')).toBe('/havy_happy.png')
  })
})
