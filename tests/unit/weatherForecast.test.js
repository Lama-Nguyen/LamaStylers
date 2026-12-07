import { describe, expect, it } from 'vitest'
import { mapDailyForecast } from '../../api/_lib/weatherApi.ts'

const daily = {
  time: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'],
  temperature_2m_max: [24.4, 25.1, 23, 22.6, 26, 27.2, 25, 24],
  temperature_2m_min: [18.2, 19, 17.5, 16, 20.1, 21, 19.4, 18],
  precipitation_probability_max: [10, 80, 0, 30, 5, 0, 20, 60],
  weather_code: [0, 61, 1, 3, 0, 2, 80, 95],
}

describe('mapDailyForecast', () => {
  it('trả đúng 7 ngày đầu, làm tròn nhiệt độ, map mã WMO sang nhãn', () => {
    const out = mapDailyForecast(daily)
    expect(out).toHaveLength(7)
    expect(out[0]).toEqual({ date: '2026-12-01', maxC: 24, minC: 18, precipProb: 10, condition: 'Trời quang' })
    expect(out[1].condition).toBe('Mưa')
    expect(out[1].precipProb).toBe(80)
    expect(out[6].date).toBe('2026-12-07')
  })

  it('daily trống → null', () => {
    expect(mapDailyForecast({})).toBeNull()
    expect(mapDailyForecast(null)).toBeNull()
  })

  it('ít hơn 7 ngày → trả đúng số ngày có', () => {
    const out = mapDailyForecast({ ...daily, time: daily.time.slice(0, 3) })
    expect(out).toHaveLength(3)
  })
})
