import { withAuth, HttpsError } from '../_lib/withAuth.js';
import { extractWeatherLocation, fetchCurrentWeather, signWeatherContext } from '../_lib/weatherApi.js';

const handler = withAuth(async ({ data }: any) => {
  const message = typeof data?.message === 'string' ? data.message.slice(0, 500) : ''
  const location = extractWeatherLocation(message)
  if (!location) return { available: false, reason: 'location-required' }
  // Open-Meteo không cần key nên không còn cửa "not-configured" — chỉ khi
  // cả Open-Meteo lẫn fallback WeatherAPI đều lỗi mới báo unavailable.
  try {
    const weather = await fetchCurrentWeather(location)
    return { available: true, weather, weatherToken: signWeatherContext(weather) }
  } catch (error: any) {
    console.warn('[getWeather] Weather request failed:', error.message)
    throw new HttpsError('unavailable', 'Không lấy được dữ liệu thời tiết lúc này. Vui lòng thử lại sau.')
  }
})

export default handler
