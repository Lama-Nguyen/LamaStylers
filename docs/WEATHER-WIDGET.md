# Widget thời tiết trang chủ — v3.1.7 (2026-12-01)

## User yêu cầu
Thời tiết tự động hiển thị theo khu vực user muốn, tùy biến được.

## Trước đây
Thời tiết chỉ xuất hiện trong chat Hạ Vy, và chỉ khi câu hỏi có kèm tên
thành phố ("Hôm nay ở Hà Nội trời thế nào…"). Không tên thành phố →
không có thời tiết.

## Bây giờ
Thẻ **🌤️ Thời tiết** ở đầu trang chủ, ngay dưới phần chào:

- **Lần đầu:** user chọn khu vực — bấm 1 trong 8 thành phố gợi ý
  (Hà Nội, TP. Hồ Chí Minh, Đà Nẵng, Huế, Cần Thơ, Hải Phòng, Nha Trang,
  Đà Lạt), gõ tên thành phố/tỉnh khác, hoặc bấm "📍 Dùng vị trí hiện tại"
  (GPS của trình duyệt, cần cho phép truy cập vị trí).
- **Các lần sau:** tự tải thời tiết khu vực đó mỗi khi mở trang chủ.
- **Đổi lúc nào cũng được:** nút "Đổi khu vực" trên thẻ; có cả "Tải lại"
  và "Xóa khu vực".
- **Hiển thị:** nhiệt độ lớn, trạng thái (Trời quang/Mưa/…), cảm giác,
  cao/thấp trong ngày, độ ẩm, gió, % mưa, giờ địa phương, gợi ý mặc đồ
  theo nhiệt độ ("Trời lạnh — mặc ấm…"), và dòng bắt buộc
  "Dữ liệu thời tiết: Open-Meteo" (giấy phép CC BY 4.0).
- **Lỗi:** không tìm thấy khu vực → báo rõ "thử tên khác"; mạng lỗi →
  báo "thử lại sau" + nút Thử lại.

## Kỹ thuật
- Endpoint mới `POST /api/getWeatherByLocation` (`api/_handlers/`,
  đăng ký trong `api/[route].ts` — vẫn 1 function duy nhất, không vượt
  giới hạn 12 function của Vercel Hobby): nhận `{ location }` (tên) hoặc
  `{ latitude, longitude }` (GPS). Luồng Hạ Vy (`getWeather`) không đổi.
- `api/_lib/weatherApi.ts`: tách lấy forecast theo tọa độ thành
  `fetchOpenMeteoByCoords`, thêm `fetchCurrentWeatherByCoords`
  (không cần geocode tên; nhãn hiển thị "Vị trí của bạn").
- Khu vực lưu ở **localStorage** (`lama_stylers_weather_location_v1`),
  theo thiết bị — không cần thêm cột Supabase, không cần chạy SQL.
  Đổi máy thì chọn lại khu vực.
- Nguồn Open-Meteo (miễn phí, không key); fallback WeatherAPI chỉ khi
  `WEATHERAPI_KEY` được set. Không tốn thêm chi phí, không cần key mới.
- Test mới: `fetchCurrentWeatherByCoords` (không geocode, tọa độ sai bị
  từ chối) — unit 110/110, integration 6/6, typecheck + lint + build PASS.

## Chưa kiểm chứng live
Widget chỉ hiển thị sau khi redeploy ZIP v3.1.7 lên Vercel. Cần Tyler
mở trang chủ, chọn khu vực lần đầu, xác nhận nhiệt độ hiển thị đúng
và nút Đổi khu vực hoạt động.
