import { describe, it, expect, vi, afterEach } from 'vitest'
import { extractWeatherLocation, fetchCurrentWeather, fetchCurrentWeatherByCoords, geocodeVariants, mapWmoCode, signWeatherContext, verifyWeatherContext } from '../../api/_lib/weatherApi.ts'

// Open-Meteo là nguồn chính (không key); WeatherAPI chỉ còn là fallback
// khi WEATHERAPI_KEY được set. fetchImpl được mock theo host.

const GEO_OK = { results: [{ name: 'Hà Nội', country: 'Vietnam', latitude: 21.0278, longitude: 105.8342 }] }
const FORECAST_OK = {
  current: { time: '2026-11-29T08:00', temperature_2m: 25.5, apparent_temperature: 27, relative_humidity_2m: 70, is_day: 1, weather_code: 2, wind_speed_10m: 8 },
  daily: { temperature_2m_max: [29], temperature_2m_min: [21], precipitation_probability_max: [10] },
}

function openMeteoFetch() {
  return vi.fn(async (url) => {
    const u = String(url)
    if (u.includes('geocoding-api.open-meteo.com')) return { ok: true, json: async () => GEO_OK }
    if (u.includes('api.open-meteo.com')) return { ok: true, json: async () => FORECAST_OK }
    throw new Error(`unexpected host: ${u}`)
  })
}

afterEach(() => {
  delete process.env.WEATHERAPI_KEY
  delete process.env.WEATHER_CONTEXT_SECRET
  delete process.env.SUPABASE_SERVICE_ROLE_KEY
})

describe('Open-Meteo (nguồn chính, không key)', () => {
  it('extracts only an explicit city from a weather-related message', () => {
    expect(extractWeatherLocation('Thời tiết ở Hà Nội hôm nay thế nào?')).toBe('Hà Nội')
    expect(extractWeatherLocation('Nhiệt độ tại TP. Hồ Chí Minh hôm nay?')).toBe('TP. Hồ Chí Minh')
    expect(extractWeatherLocation('Hôm nay trời nắng, mình nên mặc gì?')).toBe(null)
    expect(extractWeatherLocation('Mua áo ở Hà Nội')).toBe(null)
  })

  it('maps WMO weather codes to Vietnamese labels', () => {
    expect(mapWmoCode(0)).toBe('Trời quang')
    expect(mapWmoCode(1)).toBe('Ít mây')
    expect(mapWmoCode(3)).toBe('Nhiều mây')
    expect(mapWmoCode(45)).toBe('Sương mù')
    expect(mapWmoCode(51)).toBe('Mưa phùn')
    expect(mapWmoCode(61)).toBe('Mưa')
    expect(mapWmoCode(71)).toBe('Tuyết rơi')
    expect(mapWmoCode(80)).toBe('Mưa rào')
    expect(mapWmoCode(95)).toBe('Dông')
    expect(mapWmoCode(99)).toBe('Dông kèm mưa đá')
    expect(mapWmoCode(999)).toBe('Không xác định')
    expect(mapWmoCode('xx')).toBe('Không xác định')
  })

  it('geocodes the place then reads current conditions — no API key anywhere in the URLs', async () => {
    const fetchImpl = openMeteoFetch()
    const result = await fetchCurrentWeather('Hà Nội', { fetchImpl })
    const urls = fetchImpl.mock.calls.map(([u]) => String(u))
    expect(urls).toHaveLength(2)
    expect(urls[0]).toContain('geocoding-api.open-meteo.com')
    expect(urls[1]).toContain('api.open-meteo.com')
    for (const u of urls) {
      expect(new URL(u).protocol).toBe('https:')
      expect(new URL(u).searchParams.get('key')).toBe(null)
    }
    expect(result).toMatchObject({
      city: 'Hà Nội', country: 'Vietnam', tempC: 25.5, feelsLikeC: 27,
      condition: 'Mây rải rác', humidity: 70, windKph: 8, isDay: true,
      tempMaxC: 29, tempMinC: 21, precipProbMax: 10, source: 'open-meteo',
    })
  })

  it('throws when the place is not found and validates malformed locations', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ results: [] }) }))
    await expect(fetchCurrentWeather('Xyzq', { fetchImpl })).rejects.toThrow('Không tìm thấy địa điểm')
    await expect(fetchCurrentWeather('x'.repeat(81), { fetchImpl })).rejects.toThrow('không hợp lệ')
  })

  it('throws the original error when Open-Meteo fails and no fallback key is set', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('network down') })
    await expect(fetchCurrentWeather('Hà Nội', { fetchImpl })).rejects.toThrow('network down')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('fetchCurrentWeatherByCoords — widget trang chủ (v3.1.7)', () => {
  it('reads current conditions from coordinates without geocoding', async () => {
    const fetchImpl = vi.fn(async (url) => {
      const u = String(url)
      if (u.includes('api.open-meteo.com')) return { ok: true, json: async () => FORECAST_OK }
      throw new Error(`unexpected host: ${u}`)
    })
    const result = await fetchCurrentWeatherByCoords(21.0278, 105.8342, { fetchImpl })
    const urls = fetchImpl.mock.calls.map(([u]) => String(u))
    expect(urls).toHaveLength(1)
    expect(urls[0]).toContain('api.open-meteo.com')
    expect(new URL(urls[0]).searchParams.get('latitude')).toBe('21.0278')
    expect(result).toMatchObject({
      city: 'Vị trí của bạn', tempC: 25.5, feelsLikeC: 27,
      condition: 'Mây rải rác', humidity: 70, windKph: 8, isDay: true,
      tempMaxC: 29, tempMinC: 21, precipProbMax: 10, source: 'open-meteo',
    })
  })

  it('rejects invalid coordinates', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => FORECAST_OK }))
    await expect(fetchCurrentWeatherByCoords(91, 0, { fetchImpl })).rejects.toThrow('Tọa độ không hợp lệ')
    await expect(fetchCurrentWeatherByCoords(0, 181, { fetchImpl })).rejects.toThrow('Tọa độ không hợp lệ')
    await expect(fetchCurrentWeatherByCoords('xx', 0, { fetchImpl })).rejects.toThrow('Tọa độ không hợp lệ')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('WeatherAPI fallback (chỉ khi có WEATHERAPI_KEY)', () => {
  it('falls back to WeatherAPI when Open-Meteo fails and the key is set', async () => {
    process.env.WEATHERAPI_KEY = 'test-key'
    const fetchImpl = vi.fn(async (url) => {
      const u = String(url)
      if (u.includes('open-meteo.com')) throw new Error('open-meteo down')
      if (u.includes('api.weatherapi.com')) {
        return { ok: true, json: async () => ({
          location: { name: 'Hà Nội', country: 'Vietnam', localtime: '2026-11-26 08:00' },
          current: { temp_c: 25.5, feelslike_c: 27, condition: { text: 'Partly cloudy' }, humidity: 70, wind_kph: 8, is_day: 1 },
          forecast: { forecastday: [{ day: { maxtemp_c: 29, mintemp_c: 21, daily_chance_of_rain: 40 } }] },
        }) }
      }
      throw new Error(`unexpected host: ${u}`)
    })
    const result = await fetchCurrentWeather('Hà Nội', { fetchImpl })
    const waUrl = new URL(fetchImpl.mock.calls.find(([u]) => String(u).includes('weatherapi.com'))[0])
    expect(waUrl.searchParams.get('key')).toBe('test-key')
    expect(waUrl.pathname).toContain('forecast.json')
    expect(result).toMatchObject({ city: 'Hà Nội', tempC: 25.5, condition: 'Partly cloudy', isDay: true, source: 'weatherapi', tempMaxC: 29, tempMinC: 21, precipProbMax: 40 })
  })
})

describe('sign/verify weather context', () => {
  it('accepts fresh server-signed context and rejects tampered, expired or wrong-secret tokens', () => {
    const now = 1_000_000
    const weather = { city: 'Hà Nội', tempC: 25, condition: 'Nắng' }
    const token = signWeatherContext(weather, { secret: 'secret', now })
    expect(verifyWeatherContext(token, { secret: 'secret', now: now + 1 })).toEqual(weather)
    expect(verifyWeatherContext(`${token}x`, { secret: 'secret', now })).toBe(null)
    expect(verifyWeatherContext(token, { secret: 'wrong', now })).toBe(null)
    expect(verifyWeatherContext(token, { secret: 'secret', now: now + 5 * 60_000 + 1 })).toBe(null)
  })

  it('returns null when no signing secret is configured anywhere', () => {
    const weather = { city: 'Hà Nội', tempC: 25 }
    expect(signWeatherContext(weather, { now: 1_000_000 })).toBe(null)
    expect(verifyWeatherContext('x.y', { now: 1_000_000 })).toBe(null)
  })

  it('falls back to SUPABASE_SERVICE_ROLE_KEY as the signing secret when nothing else is set', () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc-secret'
    const now = 1_000_000
    const weather = { city: 'Hà Nội', tempC: 25 }
    const token = signWeatherContext(weather, { now })
    expect(token).toBeTruthy()
    expect(verifyWeatherContext(token, { now: now + 1 })).toEqual(weather)
  })
})

describe('geocodeVariants — địa danh nhỏ Open-Meteo không có (v3.1.40)', () => {
  it('tách "Phố Ràng, Bảo Yên, Lào Cai" thành các biến thể từ cụ thể → chung', () => {
    expect(geocodeVariants('Phố Ràng, Bảo Yên, Lào Cai')).toEqual([
      'Phố Ràng, Bảo Yên, Lào Cai',
      'Bảo Yên, Lào Cai',
      'Lào Cai',
      'Phố Ràng',
      'Bảo Yên',
    ])
  })

  it('bỏ tiền tố hành chính: "thị trấn Phố Ràng" → "Phố Ràng"', () => {
    expect(geocodeVariants('thị trấn Phố Ràng')).toEqual(['thị trấn Phố Ràng', 'Phố Ràng'])
  })

  it('tên 1 phần không đổi, chuỗi rỗng trả mảng rỗng', () => {
    expect(geocodeVariants('Hà Nội')).toEqual(['Hà Nội'])
    expect(geocodeVariants('')).toEqual([])
  })

  it('rớt xuống "Lào Cai" khi Open-Meteo không có Phố Ràng/Bảo Yên, vẫn có dự báo 7 ngày', async () => {
    const forecast7 = {
      current: { time: '2026-12-02T08:00', temperature_2m: 18, apparent_temperature: 18, relative_humidity_2m: 80, is_day: 1, weather_code: 61, wind_speed_10m: 5 },
      daily: {
        time: ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'],
        temperature_2m_max: [20, 21, 22, 23, 24, 25, 26],
        temperature_2m_min: [15, 16, 15, 16, 17, 18, 17],
        precipitation_probability_max: [80, 70, 60, 50, 40, 30, 20],
        weather_code: [61, 61, 3, 2, 1, 0, 0],
      },
    }
    const fetchImpl = vi.fn(async (url) => {
      const u = new URL(String(url))
      if (u.host.includes('geocoding-api.open-meteo.com')) {
        const name = u.searchParams.get('name')
        if (name === 'Lào Cai') return { ok: true, json: async () => ({ results: [{ name: 'Lào Cai', country: 'Việt Nam', latitude: 22.48556, longitude: 103.97066 }] }) }
        return { ok: true, json: async () => ({ results: [] }) }
      }
      if (u.host.includes('api.open-meteo.com')) return { ok: true, json: async () => forecast7 }
      throw new Error(`unexpected host: ${u.host}`)
    })
    const result = await fetchCurrentWeather('Phố Ràng, Bảo Yên, Lào Cai', { fetchImpl })
    expect(result.city).toBe('Lào Cai')
    expect(result.source).toBe('open-meteo')
    expect(result.forecast7).toHaveLength(7)
    expect(result.forecast7[0]).toMatchObject({ date: '2026-12-02', maxC: 20, minC: 15 })
  })
})

describe('WeatherAPI làm "bộ định vị" cho Open-Meteo 7 ngày (v3.1.40)', () => {
  const forecast7 = {
    current: { time: '2026-12-02T08:00', temperature_2m: 17, apparent_temperature: 17, relative_humidity_2m: 85, is_day: 1, weather_code: 61, wind_speed_10m: 4 },
    daily: {
      time: ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'],
      temperature_2m_max: [19, 20, 21, 22, 23, 24, 25],
      temperature_2m_min: [14, 15, 14, 15, 16, 17, 16],
      precipitation_probability_max: [90, 80, 70, 60, 50, 40, 30],
      weather_code: [61, 61, 3, 2, 1, 0, 0],
    },
  }

  it('Open-Meteo geocode lỗi → WeatherAPI tìm được tọa độ → Open-Meteo trả 7 ngày', async () => {
    process.env.WEATHERAPI_KEY = 'test-key'
    const fetchImpl = vi.fn(async (url) => {
      const u = String(url)
      if (u.includes('geocoding-api.open-meteo.com')) return { ok: true, json: async () => ({ results: [] }) }
      if (u.includes('api.weatherapi.com')) {
        return { ok: true, json: async () => ({
          location: { name: 'Pho Rang', region: 'Lao Cai', country: 'Vietnam', lat: 22.23, lon: 104.47, localtime: '2026-12-02 08:00' },
          current: { temp_c: 17, feelslike_c: 17, condition: { text: 'Light rain' }, humidity: 85, wind_kph: 4, is_day: 1 },
          forecast: { forecastday: [{ day: { maxtemp_c: 19, mintemp_c: 14, daily_chance_of_rain: 90 } }] },
        }) }
      }
      if (u.includes('api.open-meteo.com')) return { ok: true, json: async () => forecast7 }
      throw new Error(`unexpected host: ${u}`)
    })
    const result = await fetchCurrentWeather('Phố Ràng, Bảo Yên, Lào Cai', { fetchImpl })
    expect(result.city).toBe('Pho Rang, Lao Cai')
    expect(result.source).toBe('open-meteo')
    expect(result.forecast7).toHaveLength(7)
    expect(result.tempC).toBe(17)
  })

  it('Open-Meteo theo tọa độ cũng lỗi → dùng kết quả 1 ngày của WeatherAPI (không forecast7)', async () => {
    process.env.WEATHERAPI_KEY = 'test-key'
    const fetchImpl = vi.fn(async (url) => {
      const u = String(url)
      if (u.includes('geocoding-api.open-meteo.com')) return { ok: true, json: async () => ({ results: [] }) }
      if (u.includes('api.weatherapi.com')) {
        return { ok: true, json: async () => ({
          location: { name: 'Pho Rang', region: 'Lao Cai', country: 'Vietnam', lat: 22.23, lon: 104.47, localtime: '2026-12-02 08:00' },
          current: { temp_c: 17, feelslike_c: 17, condition: { text: 'Light rain' }, humidity: 85, wind_kph: 4, is_day: 1 },
          forecast: { forecastday: [{ day: { maxtemp_c: 19, mintemp_c: 14, daily_chance_of_rain: 90 } }] },
        }) }
      }
      if (u.includes('api.open-meteo.com')) throw new Error('open-meteo down')
      throw new Error(`unexpected host: ${u}`)
    })
    const result = await fetchCurrentWeather('Phố Ràng, Bảo Yên, Lào Cai', { fetchImpl })
    expect(result).toMatchObject({ city: 'Pho Rang', source: 'weatherapi', tempC: 17, forecast7: null })
  })
})
