import { useCallback, useEffect, useRef, useState } from 'react'
import {
  POPULAR_CITIES,
  clearWeatherLocation,
  getSavedWeatherLocation,
  getWeatherForLocation,
  saveWeatherLocation,
} from '../../services/weatherService'

// ============================================================
// WeatherWidget — thẻ thời tiết trên trang chủ (v3.1.7).
// Tự động hiển thị thời tiết theo khu vực user đã chọn:
//  - Lần đầu: user chọn 1 thành phố (gợi ý sẵn) hoặc bấm "Dùng vị trí
//    hiện tại" (GPS của trình duyệt). Lựa chọn lưu ở localStorage.
//  - Các lần sau: tự tải thời tiết khu vực đó khi mở trang chủ.
//  - Bấm "Đổi khu vực" để đổi bất cứ lúc nào.
// Nguồn: Open-Meteo (miễn phí, không key) qua /api/getWeatherByLocation;
// attribution "Dữ liệu thời tiết: Open-Meteo" bắt buộc theo CC BY 4.0.
// ============================================================

function conditionIcon(condition) {
  const c = String(condition || '')
  if (c.includes('Dông')) return '⛈️'
  if (c.includes('Tuyết') || c.includes('tuyết')) return '❄️'
  if (c.includes('Mưa')) return '🌧️'
  if (c.includes('Sương mù')) return '🌫️'
  if (c.includes('Nhiều mây')) return '☁️'
  if (c.includes('mây')) return '⛅'
  if (c.includes('quang')) return '☀️'
  return '🌤️'
}

function outfitHint(weather) {
  const temp = Number(weather?.tempC)
  const rainy = String(weather?.condition || '').includes('Mưa')
    || String(weather?.condition || '').includes('Dông')
  const prefix = rainy ? 'Nhớ mang ô/dù. ' : ''
  if (!Number.isFinite(temp)) return ''
  if (temp < 15) return `${prefix}Trời lạnh — mặc ấm, thêm áo khoác dày.`
  if (temp < 20) return `${prefix}Hơi lạnh — áo khoác nhẹ là vừa.`
  if (temp < 27) return `${prefix}Mát mẻ — mặc đồ thường ngày thoải mái.`
  if (temp < 32) return `${prefix}Hơi nóng — chọn đồ thoáng mát.`
  return `${prefix}Trời nóng — đồ mỏng, thoáng, uống đủ nước.`
}

function formatLocalTime(localTime) {
  if (!localTime) return ''
  const d = new Date(localTime)
  if (Number.isNaN(d.getTime())) return String(localTime)
  return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })
}

function weekdayShort(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`)
  if (Number.isNaN(d.getTime())) return String(dateStr || '')
  // vi-VN: "Th 2".."Th 7", "CN" → gọn thành "T2".."T7", "CN".
  return d.toLocaleDateString('vi-VN', { weekday: 'short' }).replace('Th ', 'T')
}

const cardStyle = {
  padding: 16,
  marginBottom: 20,
  textAlign: 'left',
  width: '100%',
}

const chipStyle = {
  border: '1px solid rgba(var(--gold-rgb),0.5)',
  background: 'rgba(var(--gold-rgb),0.10)',
  color: 'var(--gold-light)',
  borderRadius: 999,
  padding: '6px 12px',
  fontSize: 13,
  cursor: 'pointer',
}

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--bg-primary)',
  border: '1px solid rgba(var(--accent-rgb),0.5)',
  borderRadius: 12,
  color: 'var(--text-primary)',
  fontSize: 15,
  padding: '10px 12px',
  outline: 'none',
}

const smallBtnStyle = {
  background: 'none',
  border: '1px solid rgba(var(--gold-rgb),0.5)',
  color: 'var(--gold-light)',
  borderRadius: 999,
  padding: '5px 10px',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}

export default function WeatherWidget() {
  const [location, setLocation] = useState(null)
  const [weather, setWeather] = useState(null)
  const [status, setStatus] = useState('idle') // idle | loading | ready | error
  const [errorKind, setErrorKind] = useState(null) // not-found | unavailable | geo-denied
  const [geoError, setGeoError] = useState(null) // geo-denied | geo-timeout | geo-unavailable | unsupported
  const [editing, setEditing] = useState(false)
  const [input, setInput] = useState('')
  const [geoBusy, setGeoBusy] = useState(false)
  // (v3.1.34) Popup xin quyền vị trí — XIN TRỰC TIẾP, không chỉ hướng dẫn:
  // nút chính của popup gọi thẳng getCurrentPosition, chính lệnh này mới
  // làm trình duyệt hiện hộp thoại xin quyền GỐC. Chỉ khi lệnh đó trả về
  // code 1 (đã bị chặn cứng) thì popup mới chuyển sang hướng dẫn mở bằng
  // tay, vì trình duyệt sẽ không hỏi lại sau khi user đã bấm "Chặn".
  // Popup hiện ngay lần đầu bấm "vị trí hiện tại" mà bị chặn, rồi nhắc
  // lại sau mỗi 4 lần bấm nữa nếu vẫn chưa cấp quyền (đếm localStorage).
  const [showGeoPopup, setShowGeoPopup] = useState(false)
  // true = trình duyệt đã chặn cứng, hộp thoại gốc sẽ không hiện nữa.
  const [geoHardDenied, setGeoHardDenied] = useState(false)
  const GEO_POPUP_SHOWN_KEY = 'lama_geo_popup_shown_v1'
  const GEO_DENIED_TAPS_KEY = 'lama_geo_denied_taps_v1'
  // (v3.1.40) Ghi nhớ chặn cứng qua localStorage (sống qua reload):
  // khi đã chặn cứng, getCurrentPosition không bao giờ hiện hộp thoại
  // nữa — bấm "Thử lại vị trí" mà chỉ đếm tap rồi im lặng (như trước)
  // khiến user tưởng nút hỏng. Đã chặn cứng thì bấm là hiện ngay
  // hướng dẫn mở quyền bằng tay, không đợi đủ 4 lần bấm.
  const GEO_HARD_DENIED_KEY = 'lama_geo_hard_denied_v1'
  const isGeoHardDenied = () => {
    if (geoHardDenied) return true
    try { return window.localStorage.getItem(GEO_HARD_DENIED_KEY) === '1' } catch { return false }
  }
  const maybeShowGeoPopup = () => {
    try {
      // Đã chặn cứng: hiện ngay hướng dẫn mở quyền bằng tay, không đếm tap.
      if (isGeoHardDenied()) {
        setGeoHardDenied(true)
        setShowGeoPopup(true)
        return
      }
      // Mỗi lần popup mở lại: bắt đầu ở chế độ xin trực tiếp.
      setGeoHardDenied(false)
      if (!window.localStorage.getItem(GEO_POPUP_SHOWN_KEY)) {
        window.localStorage.setItem(GEO_POPUP_SHOWN_KEY, '1')
        window.localStorage.setItem(GEO_DENIED_TAPS_KEY, '0')
        setShowGeoPopup(true)
        return
      }
      const taps = (parseInt(window.localStorage.getItem(GEO_DENIED_TAPS_KEY) || '0', 10) || 0) + 1
      if (taps >= 4) {
        window.localStorage.setItem(GEO_DENIED_TAPS_KEY, '0')
        setShowGeoPopup(true)
      } else {
        window.localStorage.setItem(GEO_DENIED_TAPS_KEY, String(taps))
      }
    } catch { /* localStorage bị chặn: chỉ bỏ qua popup, không chặn tính năng */ }
  }
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const loadWeather = useCallback(async (loc) => {
    setStatus('loading')
    setErrorKind(null)
    setGeoError(null)
    try {
      const res = await getWeatherForLocation(
        loc.type === 'city' ? loc.name : { latitude: loc.latitude, longitude: loc.longitude },
      )
      if (!mountedRef.current) return
      if (res?.available && res.weather) {
        setWeather(res.weather)
        setStatus('ready')
      } else if (res?.reason === 'not-found') {
        setErrorKind('not-found')
        setStatus('error')
      } else {
        setErrorKind('unavailable')
        setStatus('error')
      }
    } catch (e) {
      if (!mountedRef.current) return
      console.error('WeatherWidget lỗi:', e)
      setErrorKind('unavailable')
      setStatus('error')
    }
  }, [])

  // Lần đầu mở trang chủ: có khu vực đã lưu thì tự tải thời tiết.
  useEffect(() => {
    const saved = getSavedWeatherLocation()
    if (saved) {
      setLocation(saved)
      loadWeather(saved)
    }
  }, [loadWeather])

  const applyLocation = (loc) => {
    saveWeatherLocation(loc)
    setLocation(loc)
    setEditing(false)
    setInput('')
    loadWeather(loc)
  }

  const saveCity = () => {
    const name = input.trim()
    if (!name) return
    applyLocation({ type: 'city', name })
  }

  // (v3.1.34) Xin quyền vị trí TRỰC TIẾP: chính lệnh getCurrentPosition
  // này mới làm trình duyệt hiện hộp thoại xin quyền GỐC. onDenied chạy
  // khi bị chặn (code 1) — dùng để bật popup xin lại sau lần bấm đầu.
  const requestGeoPermission = (onDenied) => {
    if (!navigator.geolocation) {
      setGeoError('unsupported')
      setErrorKind('geo-denied')
      setStatus('error')
      return
    }
    setGeoBusy(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoBusy(false)
        setGeoHardDenied(false)
        try { window.localStorage.removeItem(GEO_HARD_DENIED_KEY) } catch { /* bỏ qua */ }
        setShowGeoPopup(false)
        applyLocation({
          type: 'coords',
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          label: 'Vị trí của bạn',
        })
      },
      (err) => {
        if (!mountedRef.current) return
        setGeoBusy(false)
        if (err?.code === 1) {
          // Bị chặn: trình duyệt sẽ không hiện hộp thoại gốc nữa cho tới
          // khi user mở quyền bằng tay — popup chuyển sang hướng dẫn.
          setGeoHardDenied(true)
          try { window.localStorage.setItem(GEO_HARD_DENIED_KEY, '1') } catch { /* bỏ qua */ }
          setGeoError('geo-denied')
          setErrorKind('geo-denied')
          setStatus('error')
          onDenied?.()
        } else {
          setGeoError(err?.code === 3 ? 'geo-timeout' : 'geo-unavailable')
          setErrorKind('geo-denied')
          setStatus('error')
        }
      },
      { timeout: 10000, maximumAge: 60000 },
    )
  }

  const useCurrentPosition = () => {
    // Đã chặn cứng: getCurrentPosition không bao giờ hiện hộp thoại
    // nữa — mở thẳng hướng dẫn mở quyền bằng tay, không gọi lại cho có.
    if (isGeoHardDenied()) {
      setGeoHardDenied(true)
      setShowGeoPopup(true)
      return
    }
    // Lần đầu bấm "vị trí hiện tại": xin trực tiếp luôn. Bị chặn thì
    // bật popup xin lại (lần đầu), rồi nhắc lại sau mỗi 4 lần bấm nữa.
    requestGeoPermission(() => maybeShowGeoPopup())
  }

  const startEditing = () => {
    setInput(location?.type === 'city' ? location.name : '')
    setEditing(true)
  }

  const resetLocation = () => {
    clearWeatherLocation()
    setLocation(null)
    setWeather(null)
    setStatus('idle')
    setErrorKind(null)
    setEditing(false)
  }

  const locationLabel = location?.type === 'city'
    ? location.name
    : (location?.label || 'Vị trí của bạn')

  const errorMessage = errorKind === 'not-found'
    ? 'Không tìm thấy khu vực này — thử nhập dạng "Tên thành phố, Tỉnh", VD: Bảo Yên, Lào Cai.'
    : errorKind === 'geo-denied' && geoError === 'geo-denied'
      ? 'Chưa được cấp quyền vị trí — bấm “📍 Thử lại vị trí” để xin cấp quyền trực tiếp.'
      : errorKind === 'geo-denied' && geoError === 'geo-timeout'
        ? 'Lấy vị trí quá lâu (hết 10 giây) — kiểm tra GPS/mạng rồi thử lại.'
        : errorKind === 'geo-denied' && geoError === 'unsupported'
          ? 'Trình duyệt này không hỗ trợ lấy vị trí — nhập tên thành phố bên dưới.'
          : errorKind === 'geo-denied'
            ? 'Không xác định được vị trí lúc này — thử lại hoặc nhập tên thành phố.'
            : 'Không lấy được dữ liệu thời tiết lúc này. Kiểm tra mạng rồi thử lại.'

  return (
    <div className="atelier-card" style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <div className="eyebrow" style={{ flex: 1 }}>🌤️ Thời tiết</div>
        {location && status === 'ready' && (
          <button type="button" onClick={() => loadWeather(location)} style={smallBtnStyle} aria-label="Tải lại thời tiết">
            ⟳ Tải lại
          </button>
        )}
        {location && (
          <button type="button" onClick={startEditing} style={smallBtnStyle}>
            Đổi khu vực
          </button>
        )}
      </div>

      {/* Đang tải */}
      {status === 'loading' && (
        <div aria-live="polite" style={{ padding: '8px 0' }}>
          <div style={{ height: 28, width: '55%', borderRadius: 8, background: 'rgba(var(--accent-rgb),0.25)', marginBottom: 8 }} />
          <div style={{ height: 14, width: '80%', borderRadius: 8, background: 'rgba(var(--accent-rgb),0.18)', marginBottom: 6 }} />
          <div style={{ height: 14, width: '60%', borderRadius: 8, background: 'rgba(var(--accent-rgb),0.18)' }} />
        </div>
      )}

      {/* Đã có thời tiết */}
      {status === 'ready' && weather && (
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 34, fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1 }}>
              {Math.round(Number(weather.tempC))}°
            </span>
            <span style={{ fontSize: 22 }}>{conditionIcon(weather.condition)}</span>
            <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{weather.condition}</span>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {locationLabel}{weather.country ? `, ${weather.country}` : ''}
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', marginTop: 10, fontSize: 13, color: 'var(--text-secondary)' }}>
            <span>🌡️ Cảm giác {Math.round(Number(weather.feelsLikeC))}°</span>
            {Number.isFinite(Number(weather.tempMaxC)) && Number.isFinite(Number(weather.tempMinC)) && (
              <span>↑{Math.round(Number(weather.tempMaxC))}° ↓{Math.round(Number(weather.tempMinC))}°</span>
            )}
            {Number.isFinite(Number(weather.humidity)) && <span>💧 {Math.round(Number(weather.humidity))}%</span>}
            {Number.isFinite(Number(weather.windKph)) && <span>💨 {Math.round(Number(weather.windKph))} km/h</span>}
            {Number.isFinite(Number(weather.precipProbMax)) && <span>🌧️ {Math.round(Number(weather.precipProbMax))}% mưa</span>}
          </div>
          {outfitHint(weather) && (
            <div style={{ marginTop: 10, fontSize: 13, color: 'var(--gold-light)' }}>
              👗 {outfitHint(weather)}
            </div>
          )}
          {/* (v3.1.29) Dự báo 7 ngày tính từ hôm nay. */}
          {Array.isArray(weather.forecast7) && weather.forecast7.length > 1 && (
            <div style={{ marginTop: 14 }}>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 8px' }}>Dự báo 7 ngày</p>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                {weather.forecast7.map((d, i) => (
                  <div key={d.date} style={{ flex: '0 0 62px', textAlign: 'center', background: 'var(--surface-subtle)', borderRadius: 10, padding: '8px 4px' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{i === 0 ? 'Hôm nay' : weekdayShort(d.date)}</div>
                    <div style={{ fontSize: 18, margin: '4px 0' }}>{conditionIcon(d.condition)}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{d.maxC ?? '–'}°</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.minC ?? '–'}°</div>
                    {Number.isFinite(d.precipProb) && <div style={{ fontSize: 11, color: 'var(--accent-light)', marginTop: 2 }}>🌧️ {d.precipProb}%</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text-muted)' }}>
            {weather.localTime ? `${formatLocalTime(weather.localTime)} · ` : ''}Dữ liệu thời tiết: Open-Meteo
          </div>
        </div>
      )}

      {/* Lỗi */}
      {status === 'error' && (
        <div role="alert" style={{ fontSize: 14, color: 'var(--text-primary)' }}>
          {errorMessage}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            {errorKind === 'geo-denied' && (
              <button type="button" onClick={useCurrentPosition} disabled={geoBusy} style={smallBtnStyle}>{geoBusy ? 'Đang lấy vị trí…' : '📍 Thử lại vị trí'}</button>
            )}
            {location && (
              <button type="button" onClick={() => loadWeather(location)} style={smallBtnStyle}>Thử lại →</button>
            )}
            <button type="button" onClick={startEditing} style={smallBtnStyle}>Đổi khu vực</button>
            {location && (
              <button type="button" onClick={resetLocation} style={{ ...smallBtnStyle, borderColor: 'rgba(232,93,117,0.5)', color: '#E85D75' }}>
                Xóa khu vực
              </button>
            )}
          </div>
        </div>
      )}

      {/* Chưa chọn khu vực, hoặc đang sửa */}
      {(status === 'idle' || editing) && (
        <div>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '4px 0 12px' }}>
            {editing
              ? 'Chọn khu vực khác để xem thời tiết:'
              : 'Chọn khu vực của bạn để xem thời tiết mỗi khi mở app:'}
          </p>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') saveCity() }}
            placeholder="VD: Bảo Yên, Lào Cai"
            aria-label="Tên khu vực"
            style={inputStyle}
          />
          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '6px 0 0' }}>
            Nhập theo dạng “Tên huyện/thành phố, Tỉnh” — VD: Bảo Yên, Lào Cai. Nhập tên huyện không kèm tỉnh thường không tìm thấy.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {POPULAR_CITIES.map((city) => (
              <button key={city} type="button" onClick={() => applyLocation({ type: 'city', name: city })} style={chipStyle}>
                {city}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={useCurrentPosition}
              disabled={geoBusy}
              style={{ ...smallBtnStyle, padding: '8px 14px', fontSize: 13 }}
            >
              {geoBusy ? 'Đang lấy vị trí…' : '📍 Dùng vị trí hiện tại'}
            </button>
            {input.trim() && (
              <button
                type="button"
                onClick={saveCity}
                style={{ ...smallBtnStyle, padding: '8px 14px', fontSize: 13, background: 'rgba(var(--gold-rgb),0.15)' }}
              >
                Lưu khu vực
              </button>
            )}
            {editing && (
              <button type="button" onClick={() => setEditing(false)} style={{ ...smallBtnStyle, padding: '8px 14px', fontSize: 13 }}>
                Hủy
              </button>
            )}
          </div>
        </div>
      )}

      {/* (v3.1.34) Popup xin quyền vị trí — XIN TRỰC TIẾP: nút chính gọi
          thẳng getCurrentPosition để trình duyệt hiện hộp thoại xin quyền
          gốc. Chỉ khi bị chặn cứng (trình duyệt không hỏi lại nữa) thì
          popup mới hiện hướng dẫn mở quyền bằng tay. */}
      {showGeoPopup && (
        <div
          role="dialog" aria-label="Cho phép truy cập vị trí"
          style={{ position: 'fixed', inset: 0, background: 'rgba(10,8,20,0.75)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', zIndex: 300 }}
          onClick={() => setShowGeoPopup(false)}
        >
          <div
            style={{ width: '100%', maxWidth: 520, background: 'var(--bg-primary)', borderRadius: '20px 20px 0 0', padding: '20px 18px 28px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ width: 40, height: 4, borderRadius: 2, background: 'var(--border)', margin: '0 auto 16px' }} />
            <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 8px' }}>📍 Cho phép Lama Stylers dùng vị trí của bạn?</h3>
            {!geoHardDenied ? (
              <>
                <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '0 0 18px', lineHeight: 1.6 }}>
                  App cần vị trí để hiện thời tiết đúng chỗ bạn đang đứng và gợi ý outfit hợp thời tiết hôm nay.
                </p>
                <button
                  type="button"
                  onClick={() => requestGeoPermission()}
                  disabled={geoBusy}
                  className="btn-primary"
                  style={{ width: '100%', marginBottom: 8 }}
                >
                  {geoBusy ? 'Đang xin quyền…' : '✅ Cho phép dùng vị trí'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGeoPopup(false)}
                  style={{ width: '100%', padding: '10px', borderRadius: 10, border: '1px solid var(--bg-elevated)', background: 'transparent', color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer' }}
                >
                  Không cho phép
                </button>
              </>
            ) : (
              <>
                <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '0 0 8px', lineHeight: 1.6 }}>
                  Trình duyệt đã chặn quyền vị trí cho trang này nên không hiện hộp thoại xin quyền nữa.
                </p>
                <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '0 0 18px', lineHeight: 1.6 }}>
                  Mở bằng tay: bấm biểu tượng 🔒 trên thanh địa chỉ (hoặc ⋮ → Cài đặt trang web) → <b style={{ color: 'var(--text-primary)' }}>Vị trí → Cho phép</b>, rồi bấm nút bên dưới để thử lại. Nếu mở ở trang web rồi mà vẫn không được, kiểm tra thêm quyền vị trí của trình duyệt trong Cài đặt điện thoại (Cài đặt → Ứng dụng → Chrome → Quyền → Vị trí).
                </p>
                <button
                  type="button"
                  onClick={() => requestGeoPermission()}
                  disabled={geoBusy}
                  className="btn-primary"
                  style={{ width: '100%', marginBottom: 8 }}
                >
                  {geoBusy ? 'Đang lấy vị trí…' : '📍 Đã bật rồi — thử lại'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGeoPopup(false)}
                  style={{ width: '100%', padding: '10px', borderRadius: 10, border: '1px solid var(--bg-elevated)', background: 'transparent', color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer' }}
                >
                  Để sau — nhập tên thành phố cũng được
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
