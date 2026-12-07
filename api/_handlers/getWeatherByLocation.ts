// getWeatherByLocation — thời tiết cho widget trang chủ (v3.1.7).
// Khác getWeather (dùng cho Hạ Vy, trích địa điểm từ câu chat): endpoint
// này nhận trực tiếp tên khu vực HOẶC tọa độ GPS mà user đã chọn/lưu.
//   POST /api/getWeatherByLocation { location: "Hà Nội" }
//   POST /api/getWeatherByLocation { latitude: 21.02, longitude: 105.85 }
// Trả { available: true, weather } hoặc { available: false, reason }:
//   - 'location-required': không gửi location lẫn tọa độ.
//   - 'not-found': Open-Meteo geocode không tìm thấy tên khu vực đó
//     (widget hiển thị "không tìm thấy khu vực này").
// Lỗi khác (mạng/Open-Meteo lỗi) → throw 'unavailable' như getWeather.
// Nguồn chính Open-Meteo (miễn phí, không key); fallback WeatherAPI chỉ
// khi WEATHERAPI_KEY được set — xem api/_lib/weatherApi.ts.
import { withAuth, HttpsError } from '../_lib/withAuth.js';
import { fetchCurrentWeather, fetchCurrentWeatherByCoords } from '../_lib/weatherApi.js';

const handler = withAuth(async ({ data }: any) => {
  const location = typeof data?.location === 'string' ? data.location.trim() : ''
  const latitude = Number(data?.latitude)
  const longitude = Number(data?.longitude)
  const hasCoords = Number.isFinite(latitude) && Number.isFinite(longitude)

  if (location) {
    if (location.length > 80) {
      throw new HttpsError('invalid-argument', 'Tên khu vực quá dài')
    }
    try {
      const weather = await fetchCurrentWeather(location)
      return { available: true, weather }
    } catch (error: any) {
      if (String(error?.message || '').includes('Không tìm thấy địa điểm')) {
        return { available: false, reason: 'not-found' }
      }
      console.warn('[getWeatherByLocation] Weather request failed:', error.message)
      throw new HttpsError('unavailable', 'Không lấy được dữ liệu thời tiết lúc này. Vui lòng thử lại sau.')
    }
  }

  if (hasCoords) {
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      throw new HttpsError('invalid-argument', 'Tọa độ không hợp lệ')
    }
    try {
      const weather = await fetchCurrentWeatherByCoords(latitude, longitude)
      return { available: true, weather }
    } catch (error: any) {
      console.warn('[getWeatherByLocation] Weather request failed:', error.message)
      throw new HttpsError('unavailable', 'Không lấy được dữ liệu thời tiết lúc này. Vui lòng thử lại sau.')
    }
  }

  return { available: false, reason: 'location-required' }
})

export default handler
