// weatherApi.ts — thời tiết cho Hạ Vy.
// Nguồn chính: Open-Meteo (https://open-meteo.com) — MIỄN PHÍ, KHÔNG cần key,
// không cần đăng ký. Dữ liệu dùng theo giấy phép CC BY 4.0 (cần ghi nguồn
// "Dữ liệu thời tiết: Open-Meteo" ở chỗ hiển thị — xem HaVyCompanion).
// Fallback: WeatherAPI.com — CHỈ khi WEATHERAPI_KEY còn được set (đúng prompt).
// Luồng: Geocoding API đổi tên địa điểm → vĩ độ/kinh độ, rồi Forecast API lấy
// thời tiết hiện tại. Mã thời tiết WMO được map sang nhãn tiếng Việt.

import * as crypto from 'node:crypto';

const WEATHER_TERMS = /thời tiết|nhiệt độ|mưa|nắng|dự báo|trời lạnh|trời nóng/i
const CITY_RE = /(?:^|\s)(?:ở|tại)\s+([\p{L}][\p{L}\s.'’-]{1,70})/iu

function extractWeatherLocation(message: any) {
  const text = String(message || '').trim()
  if (!WEATHER_TERMS.test(text)) return null
  const match = text.match(CITY_RE)
  if (!match) return null
  const location = match[1].split(/\s+(?:hôm nay|ngày mai|tuần này|thì|và|mình|bạn|cho mình)|[?!,;]/i)[0].trim().replace(/[.]+$/, '')
  return location.length >= 2 ? location.slice(0, 80) : null
}

// ---------- Mã thời tiết WMO (Open-Meteo) → nhãn tiếng Việt ----------
// 0 trời quang, 1/2/3 mây tăng dần, 45/48 sương mù, 51/53/55 mưa phùn,
// 56/57 mưa phùn đóng băng, 61/63/65 mưa, 66/67 mưa đóng băng, 71/73/75
// tuyết, 77 hạt tuyết, 80/81/82 mưa rào, 85/86 mưa tuyết, 95 dông,
// 96/99 dông kèm mưa đá.
export function mapWmoCode(code: unknown): string {
  const c = Number(code)
  if (!Number.isFinite(c)) return 'Không xác định'
  if (c === 0) return 'Trời quang'
  if (c === 1) return 'Ít mây'
  if (c === 2) return 'Mây rải rác'
  if (c === 3) return 'Nhiều mây'
  if (c === 45 || c === 48) return 'Sương mù'
  if (c === 51 || c === 53 || c === 55) return 'Mưa phùn'
  if (c === 56 || c === 57) return 'Mưa phùn đóng băng'
  if (c === 61 || c === 63 || c === 65) return 'Mưa'
  if (c === 66 || c === 67) return 'Mưa đóng băng'
  if (c === 71 || c === 73 || c === 75) return 'Tuyết rơi'
  if (c === 77) return 'Hạt tuyết'
  if (c === 80 || c === 81 || c === 82) return 'Mưa rào'
  if (c === 85 || c === 86) return 'Mưa tuyết'
  if (c === 95) return 'Dông'
  if (c === 96 || c === 99) return 'Dông kèm mưa đá'
  return 'Không xác định'
}

const OPEN_METEO_TIMEOUT_MS = 3000

// (v3.1.29) Dự báo 7 ngày từ mảng daily của Open-Meteo (mặc định trả 7 ngày).
export function mapDailyForecast(daily: any): any[] | null {
  const dates = daily?.time
  if (!Array.isArray(dates) || !dates.length) return null
  const maxs = daily.temperature_2m_max || []
  const mins = daily.temperature_2m_min || []
  const probs = daily.precipitation_probability_max || []
  const codes = daily.weather_code || daily.weathercode || []
  return dates.slice(0, 7).map((date: string, i: number) => ({
    date,
    maxC: Number.isFinite(Number(maxs[i])) ? Math.round(Number(maxs[i])) : null,
    minC: Number.isFinite(Number(mins[i])) ? Math.round(Number(mins[i])) : null,
    precipProb: Number.isFinite(Number(probs[i])) ? Math.round(Number(probs[i])) : null,
    condition: mapWmoCode(codes[i]),
  }))
}

async function fetchJson(url: URL, fetchImpl: any, timeoutMs: number): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
    if (!response.ok) throw new Error(`HTTP ${response.status} từ ${url.host}`)
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

// (v3.1.40) Open-Meteo không có nhiều địa danh nhỏ của Việt Nam
// (vd. "Phố Ràng", "Bảo Yên" đều trả rỗng dù viết có/không dấu).
// Thử các biến thể từ cụ thể → chung, chạy song song (mỗi biến thể
// tối đa 3s, tổng thời gian ≈ 1 lần gọi): tên đầy đủ, bỏ tiền tố
// hành chính ("thị trấn Phố Ràng" → "Phố Ràng"), rồi từng phần sau
// dấu phẩy từ dài → ngắn ("Bảo Yên, Lào Cai" → "Lào Cai").
// Biến thể đầu tiên có kết quả sẽ thắng — tên hiển thị là nơi tìm
// được thật (vd. nhập "Phố Ràng, Bảo Yên, Lào Cai" mà chỉ có Lào Cai
// thì hiện thời tiết Lào Cai, kèm dự báo 7 ngày).
const ADMIN_PREFIX_RE = /^(thị trấn|thị xã|thành phố|tỉnh|huyện|quận|xã|phường)\s+/i

export function geocodeVariants(q: string): string[] {
  const base = String(q || '').trim()
  if (!base) return []
  const out: string[] = []
  const push = (s: string) => {
    const t = String(s || '').trim()
    if (t && !out.includes(t)) out.push(t)
  }
  push(base)
  push(base.replace(ADMIN_PREFIX_RE, ''))
  const parts = base.split(',').map((s) => s.trim()).filter(Boolean)
  for (let i = 1; i < parts.length; i++) push(parts.slice(i).join(', '))
  for (const p of parts) push(p.replace(ADMIN_PREFIX_RE, ''))
  return out.slice(0, 5)
}

async function geocodeOne(q: string, fetchImpl: any): Promise<{ name: string; country: string; latitude: number; longitude: number }> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', q)
  url.searchParams.set('count', '1')
  url.searchParams.set('language', 'vi')
  url.searchParams.set('format', 'json')
  const data = await fetchJson(url, fetchImpl, OPEN_METEO_TIMEOUT_MS)
  const hit = data?.results?.[0]
  if (!hit || !Number.isFinite(hit?.latitude) || !Number.isFinite(hit?.longitude)) {
    throw new Error('Không tìm thấy địa điểm')
  }
  return { name: hit.name, country: hit.country || '', latitude: hit.latitude, longitude: hit.longitude }
}

async function geocodeOpenMeteo(q: string, fetchImpl: any): Promise<{ name: string; country: string; latitude: number; longitude: number }> {
  const variants = geocodeVariants(q)
  const results = await Promise.allSettled(variants.map((v) => geocodeOne(v, fetchImpl)))
  for (const r of results) {
    if (r.status === 'fulfilled') return r.value
  }
  // Lỗi mạng/HTTP (không phải "không có kết quả") phải lộ nguyên bản để
  // caller báo "không lấy được thời tiết", không được ngụy trang thành
  // "không tìm thấy địa điểm" (sai thông báo cho user).
  const networkErr = results.find((r) => r.status === 'rejected' && (r as any).reason?.message !== 'Không tìm thấy địa điểm')
  if (networkErr) throw (networkErr as any).reason
  throw new Error('Không tìm thấy địa điểm')
}

async function fetchOpenMeteoByCoords(latitude: number, longitude: number, cityLabel: string, country: string, fetchImpl: any): Promise<any> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(latitude))
  url.searchParams.set('longitude', String(longitude))
  url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m')
  url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code')
  url.searchParams.set('forecast_days', '7')
  url.searchParams.set('timezone', 'auto')
  const data = await fetchJson(url, fetchImpl, OPEN_METEO_TIMEOUT_MS)
  const cur = data?.current
  if (!cur || !Number.isFinite(cur?.temperature_2m) || !Number.isFinite(cur?.weather_code)) {
    throw new Error('Open-Meteo response invalid')
  }
  const daily = data?.daily || {}
  return {
    city: cityLabel,
    country,
    localTime: cur.time,
    tempC: cur.temperature_2m,
    feelsLikeC: Number.isFinite(cur.apparent_temperature) ? cur.apparent_temperature : cur.temperature_2m,
    condition: mapWmoCode(cur.weather_code),
    humidity: cur.relative_humidity_2m,
    windKph: cur.wind_speed_10m,
    isDay: cur.is_day === 1,
    tempMaxC: Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] ?? null : null,
    tempMinC: Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] ?? null : null,
    precipProbMax: Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max[0] ?? null : null,
    forecast7: mapDailyForecast(daily),
    source: 'open-meteo',
  }
}

async function fetchOpenMeteoCurrent(location: string, fetchImpl: any): Promise<any> {
  const geo = await geocodeOpenMeteo(location, fetchImpl)
  return fetchOpenMeteoByCoords(geo.latitude, geo.longitude, geo.name, geo.country, fetchImpl)
}

async function fetchWeatherApiCurrent(location: string, apiKey: string, fetchImpl: any): Promise<any> {
  // (v3.1.34) Dùng forecast.json (1 ngày) thay vì current.json: current
  // không có xác suất mưa nên precipProbMax luôn null — điểm "Outfit hôm
  // nay" nhảy lung tung khi Open-Meteo lỗi và rớt sang fallback này.
  const url = new URL('https://api.weatherapi.com/v1/forecast.json')
  url.searchParams.set('key', apiKey)
  url.searchParams.set('q', location)
  url.searchParams.set('days', '1')
  url.searchParams.set('aqi', 'no')
  const data = await fetchJson(url, fetchImpl, 4500)
  if (!data?.location?.name || !Number.isFinite(data?.current?.temp_c)) throw new Error('WeatherAPI response invalid')
  // (v3.1.40) WeatherAPI chỉ đóng vai "bộ định vị" khi Open-Meteo
  // không tìm thấy tên (vd. thị trấn nhỏ như Phố Ràng): lấy tọa độ
  // WeatherAPI trả về rồi gọi Open-Meteo theo tọa độ để vẫn có dự
  // báo 7 ngày. Chỉ khi Open-Meteo theo tọa độ cũng lỗi mới dùng kết
  // quả 1 ngày của WeatherAPI (không có forecast7).
  const lat = Number(data?.location?.lat)
  const lon = Number(data?.location?.lon)
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    try {
      const label = data.location.region
        ? `${data.location.name}, ${data.location.region}`
        : data.location.name
      return await fetchOpenMeteoByCoords(lat, lon, label, data.location.country || '', fetchImpl)
    } catch { /* rớt xuống kết quả 1 ngày bên dưới */ }
  }
  const day = data?.forecast?.forecastday?.[0]?.day || {}
  const chanceOfRain = Number(day.daily_chance_of_rain)
  return {
    city: data.location.name,
    country: data.location.country,
    localTime: data.location.localtime,
    tempC: data.current.temp_c,
    feelsLikeC: data.current.feelslike_c,
    condition: data.current.condition?.text || '',
    humidity: data.current.humidity,
    windKph: data.current.wind_kph,
    isDay: data.current.is_day === 1,
    tempMaxC: Number.isFinite(Number(day.maxtemp_c)) ? Number(day.maxtemp_c) : null,
    tempMinC: Number.isFinite(Number(day.mintemp_c)) ? Number(day.mintemp_c) : null,
    precipProbMax: Number.isFinite(chanceOfRain) ? chanceOfRain : null,
    forecast7: null, // WeatherAPI fallback chỉ lấy 1 ngày, không có dự báo 7 ngày.
    source: 'weatherapi',
  }
}

// Nguồn chính Open-Meteo (không key). Chỉ khi Open-Meteo lỗi VÀ có
// WEATHERAPI_KEY thì mới fallback sang WeatherAPI; không có key thì throw
// lỗi gốc để caller báo "không lấy được thời tiết".
async function fetchCurrentWeather(location: any, { fetchImpl = global.fetch }: any = {}) {
  const q = String(location || '').trim()
  if (!q || q.length > 80) throw new Error('Địa điểm không hợp lệ')
  try {
    const weather = await fetchOpenMeteoCurrent(q, fetchImpl)
    console.info(`[weather] source=open-meteo city=${weather.city}`)
    return weather
  } catch (e: any) {
    const apiKey = process.env.WEATHERAPI_KEY
    if (!apiKey) throw e
    console.warn('[weather] Open-Meteo thất bại, fallback WeatherAPI:', e.message)
    return fetchWeatherApiCurrent(q, apiKey, fetchImpl)
  }
}

// Lấy thời tiết theo tọa độ (GPS của trình duyệt) — không cần geocode tên.
// Nhãn hiển thị là "Vị trí của bạn" (Open-Meteo không có reverse geocode
// miễn phí); fallback WeatherAPI tự trả tên địa điểm nếu có key.
async function fetchCurrentWeatherByCoords(latitude: any, longitude: any, { fetchImpl = global.fetch }: any = {}) {
  const lat = Number(latitude)
  const lon = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Error('Tọa độ không hợp lệ')
  }
  try {
    const weather = await fetchOpenMeteoByCoords(lat, lon, 'Vị trí của bạn', '', fetchImpl)
    console.info(`[weather] source=open-meteo coords=${lat},${lon}`)
    return weather
  } catch (e: any) {
    const apiKey = process.env.WEATHERAPI_KEY
    if (!apiKey) throw e
    console.warn('[weather] Open-Meteo thất bại, fallback WeatherAPI:', e.message)
    return fetchWeatherApiCurrent(`${lat},${lon}`, apiKey, fetchImpl)
  }
}

// ---------- Ký/xác thực ngữ cảnh thời tiết (chống client tự bịa) ----------
// Secret ký: WEATHER_CONTEXT_SECRET (riêng, tùy chọn) → WEATHERAPI_KEY
// (cũ, chỉ còn khi dùng fallback) → SUPABASE_SERVICE_ROLE_KEY (server-only,
// luôn có ở production). Không có secret nào → không ký/xác thực được,
// weather context bị bỏ qua (Hạ Vy vẫn trả lời bình thường).
function weatherSecret(opts: any = {}): string {
  return opts.secret || opts.apiKey
    || process.env.WEATHER_CONTEXT_SECRET
    || process.env.WEATHERAPI_KEY
    || process.env.SUPABASE_SERVICE_ROLE_KEY
    || ''
}

function signWeatherContext(weather: any, { now = Date.now(), ...opts }: any = {}) {
  const secret = weatherSecret(opts)
  if (!secret || !weather) return null
  const payload = Buffer.from(JSON.stringify({ weather, exp: now + 5 * 60_000 })).toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

function verifyWeatherContext(token: any, { now = Date.now(), ...opts }: any = {}) {
  const secret = weatherSecret(opts)
  if (!secret || typeof token !== 'string' || token.length > 2000) return null
  const [payload, supplied] = token.split('.')
  if (!payload || !supplied) return null
  const expected = crypto.createHmac('sha256', secret).update(payload).digest()
  let actual
  try { actual = Buffer.from(supplied, 'base64url') } catch { return null }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (!value.weather?.city || !Number.isFinite(value.weather?.tempC) || value.exp < now) return null
    return value.weather
  } catch { return null }
}

export { extractWeatherLocation, fetchCurrentWeather, fetchCurrentWeatherByCoords, signWeatherContext, verifyWeatherContext };
