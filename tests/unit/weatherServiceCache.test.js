// (v3.1.34) Cache thời tiết 10 phút: widget + thẻ "Outfit hôm nay" gọi
// riêng mà không cache thì có thể rớt sang 2 nguồn khác nhau và điểm
// "Hợp hôm nay" nhảy giữa các lần tải.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({ callApi: vi.fn() }))

vi.mock('../../src/services/callApi', () => ({
  callApi: mocks.callApi,
}))

function makeLocalStorage() {
  const store = new Map()
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: (k) => { store.delete(k) },
    _store: store,
  }
}

let ls
beforeEach(() => {
  vi.clearAllMocks()
  ls = makeLocalStorage()
  globalThis.window = { localStorage: ls }
})

afterEach(() => {
  delete globalThis.window
})

import { getWeatherForLocation } from '../../src/services/weatherService'

const RESULT = { available: true, weather: { tempC: 22, condition: 'Nhiều mây', precipProbMax: 10 } }

describe('getWeatherForLocation cache (v3.1.34)', () => {
  it('lần 2 cùng khu vực trong 10 phút trả cache, không gọi API nữa', async () => {
    mocks.callApi.mockResolvedValue(RESULT)
    const first = await getWeatherForLocation('Hà Nội')
    const second = await getWeatherForLocation('Hà Nội')
    expect(first).toEqual(RESULT)
    expect(second).toEqual(RESULT)
    expect(mocks.callApi).toHaveBeenCalledTimes(1)
  })

  it('khu vực khác thì gọi API mới', async () => {
    mocks.callApi.mockResolvedValue(RESULT)
    await getWeatherForLocation('Hà Nội')
    await getWeatherForLocation('Đà Nẵng')
    expect(mocks.callApi).toHaveBeenCalledTimes(2)
  })

  it('cache quá 10 phút thì gọi API lại', async () => {
    mocks.callApi.mockResolvedValue(RESULT)
    await getWeatherForLocation('Hà Nội')
    const raw = JSON.parse(ls.getItem('lama_weather_cache_v1'))
    raw.at = Date.now() - 11 * 60_000
    ls.setItem('lama_weather_cache_v1', JSON.stringify(raw))
    await getWeatherForLocation('Hà Nội')
    expect(mocks.callApi).toHaveBeenCalledTimes(2)
  })

  it('kết quả lỗi (available false) không được cache', async () => {
    mocks.callApi.mockResolvedValue({ available: false, reason: 'unavailable' })
    await getWeatherForLocation('Hà Nội')
    await getWeatherForLocation('Hà Nội')
    expect(mocks.callApi).toHaveBeenCalledTimes(2)
  })
})
