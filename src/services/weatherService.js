import { callApi } from './callApi'

export const getWeatherContextForMessage = message =>
  callApi('getWeather', { message }, { timeout: 7000, retry: false })

// ---------- Widget thời tiết trang chủ (v3.1.7) ----------
// Khu vực user chọn được lưu ở localStorage (theo thiết bị, không cần
// thêm cột Supabase): { type: 'city', name } hoặc
// { type: 'coords', latitude, longitude, label }.
const WEATHER_LOCATION_KEY = 'lama_stylers_weather_location_v1'

export const POPULAR_CITIES = [
  'Hà Nội',
  'TP. Hồ Chí Minh',
  'Đà Nẵng',
  'Huế',
  'Cần Thơ',
  'Hải Phòng',
  'Nha Trang',
  'Đà Lạt',
]

export function getSavedWeatherLocation() {
  try {
    const raw = window.localStorage.getItem(WEATHER_LOCATION_KEY)
    if (!raw) return null
    const loc = JSON.parse(raw)
    if (loc?.type === 'city' && typeof loc.name === 'string' && loc.name.trim()) {
      return { type: 'city', name: loc.name.trim().slice(0, 80) }
    }
    if (
      loc?.type === 'coords'
      && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)
      && Math.abs(loc.latitude) <= 90 && Math.abs(loc.longitude) <= 180
    ) {
      return {
        type: 'coords',
        latitude: loc.latitude,
        longitude: loc.longitude,
        label: typeof loc.label === 'string' && loc.label ? loc.label.slice(0, 80) : 'Vị trí của bạn',
      }
    }
    return null
  } catch {
    return null
  }
}

export function saveWeatherLocation(loc) {
  try {
    window.localStorage.setItem(WEATHER_LOCATION_KEY, JSON.stringify(loc))
  } catch {
    // localStorage đầy/bị chặn: widget vẫn hiển thị lần này, chỉ không nhớ.
  }
}

export function clearWeatherLocation() {
  try {
    window.localStorage.removeItem(WEATHER_LOCATION_KEY)
  } catch {
    // Bỏ qua.
  }
}

// (v3.1.34) Cache thời tiết 10 phút (localStorage): widget trang chủ và
// thẻ "Outfit nên mặc hôm nay" gọi API riêng — không cache thì 2 lần gọi
// có thể rớt sang 2 nguồn khác nhau (Open-Meteo lỗi → WeatherAPI) và
// điểm "Hợp hôm nay" nhảy giữa các lần tải (đã xảy ra 74→83 ngày 02/12).
// Thời tiết 10 phút không đổi đáng kể nên cache là an toàn; đổi khu vực
// (tên khác / tọa độ khác) thì key khác → gọi mới.
const WEATHER_CACHE_KEY = 'lama_weather_cache_v1'
const WEATHER_CACHE_TTL_MS = 10 * 60_000

function weatherCacheKey(location) {
  if (typeof location === 'string') return `city:${location.trim().toLowerCase()}`
  return `coords:${Number(location?.latitude).toFixed(2)},${Number(location?.longitude).toFixed(2)}`
}

function readWeatherCache(key) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const raw = window.localStorage.getItem(WEATHER_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.key !== key || !parsed?.weather || typeof parsed.at !== 'number') return null
    if (Date.now() - parsed.at > WEATHER_CACHE_TTL_MS) return null
    return parsed.weather
  } catch {
    return null
  }
}

function writeWeatherCache(key, weather) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ key, at: Date.now(), weather }))
  } catch { /* localStorage đầy/bị chặn: bỏ qua cache */ }
}

// location: tên thành phố (string) hoặc { latitude, longitude }.
// Trả { available: true, weather } hoặc { available: false, reason }.
export const getWeatherForLocation = async (location) => {
  const data = typeof location === 'string'
    ? { location }
    : { latitude: location.latitude, longitude: location.longitude }
  const key = weatherCacheKey(location)
  const cached = readWeatherCache(key)
  if (cached) return cached
  const result = await callApi('getWeatherByLocation', data, { timeout: 7000, retry: false })
  if (result?.available && result?.weather) writeWeatherCache(key, result)
  return result
}
