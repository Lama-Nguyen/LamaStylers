# Thay đổi trong bản vá này (Lama Stylers)

## Lỗi server / không nhập được dữ liệu
- `netlify.toml`: thêm `https://www.google.com` vào CSP `connect-src` (reCAPTCHA Enterprise bị chặn).
- `firestore.rules`: thêm `missionClaims` vào danh sách field server-only. **Phải publish rules lên Firebase** (Netlify không deploy rules).
- `geminiService.js`: timeout phân tích ảnh 7,7 giây; premium bỏ gemini-2.5-pro khỏi vision; tắt thinking cho gemini-2.5-flash.
- `apiKeyService.js` + `SettingsPage.jsx`: bỏ ràng buộc tiền tố "AIza"; test key bằng models.list.

## Nhận dạng danh mục khi thêm đồ
- Gốc lỗi: prompt AI trả `shoes` nhưng form chỉ hiểu `footwear`; khi không có kết quả AI thì mặc định `tops`.
- `lib/clothingCategory.js` (server + `src/lib/clothingCategory.js`): chuẩn hoá danh mục (tops/pants/footwear/accessories/headwear).
- `analyzeClothing.js`, `aiPrompts.js`: dùng enum đúng, trả `null` nếu không nhận ra.
- `AddClothingModal.jsx`: thêm ô chọn loại đồ (áo/quần/giày/phụ kiện/mũ) để mỗi loại hiện đúng thông số.

## Nhiệm vụ credit — user tự bấm nhận
- Server: `missions.js` (list/claim) + `lib/missionsCore.js`. Server xác minh tiến độ thật, mỗi nhiệm vụ nhận 1 lần (daily: 1 lần/ngày giờ VN).
- `grantCredits.js` nay dùng chung lõi (trước đây `first_upload` cộng +3 mà không kiểm tra).
- Client: `MissionsPanel.jsx`, `CreditBadge.jsx` (bấm ô credit để xem/nhận, chấm đỏ khi có nhiệm vụ nhận được).
- Bỏ tự cộng: `useAuth.jsx` (daily) và `wardrobeService.js` (first upload).
- Nhiệm vụ: Điểm danh +2, Thêm món đầu tiên +3, Tủ đồ 5 món +3, Outfit đầu tiên +3, Nhập số đo +2.
- Test: `tests/unit/missionsCore.test.js`.

## SEO / Accessibility (báo cáo DevTools)
- `public/robots.txt` (trước đây trả về HTML).
- `<main id="main-content">` trong `App.jsx`; alt="HaVy" cho ảnh mascot.
- Tương phản: chữ `#6B5E8A` → `#A598C7`; nút chính gradient `#7C3AED→#6D28D9`.

## Chưa làm / chưa kiểm chứng
- Chưa build (`vite build`) và chưa chạy `vitest` thật (sandbox không có mạng).
- 403 `runAggregationQuery`: do rules cũ trên Firebase hoặc App Check — cần publish rules.
- Build lại toàn bộ giao diện chưa thực hiện.

## Affiliate (vòng 1: trang Phân tích)
- `lib/affiliateCore.js`: luật tính món còn thiếu từ `clothing_items` (giày, quần tây, áo khoác theo mùa, phụ kiện, tủ lệch màu), tối đa 3 thẻ, không gọi AI.
- `getAffiliateSuggestions.js` (thẻ), `affiliateClick.js` (ghi `affiliate_clicks`: uid, sàn, loại đồ, nguồn), `go.js` (302 sang link affiliate trong env, chặn open-redirect).
- Giao diện: `MissingItemsCard.jsx` + `affiliateService.js`, gắn ngoài vùng "Lưu ảnh" của `StyleAnalysisPage.jsx`; có dòng "Liên kết tiếp thị".
- **Biến môi trường (Netlify)**: `AFFILIATE_SHOPEE_TEMPLATE`, `AFFILIATE_LAZADA_TEMPLATE` — dán đúng template từ dashboard affiliate, có `{query}` ở chỗ từ khoá, ví dụ `https://.../...keyword={query}`. Chưa đặt biến thì tính năng tự ẩn.
- Test: `tests/unit/affiliateCore.test.js`.
- Chưa làm: thẻ trong chat Hạ Vy, thẻ "outfit thiếu slot", từ khoá theo size/giới tính, thời tiết, background function.

## Mất credit/Premium sau khi thoát app vào lại
- Server (`redeemGiftCode`, `bootstrapUserDoc`) ghi đúng và không reset dữ liệu; lỗi nằm ở phía giao diện: nếu đọc `users/{uid}` từ Firestore thất bại (rules chưa publish/App Check) thì profile = null → hiện 0 credit, không Premium. Lúc vừa nhập code, UI chỉ hiện số từ phản hồi của server nên trông như đã nhận.
- Thêm `getAccountStatus.js` (đọc bằng Admin SDK) và dự phòng trong `useAuth.jsx` (`fetchProfileOnce`, `onSnapshot` lỗi) + `applyAccountStatusToProfile` trong `creditReceipt.js`.
- Gốc rễ vẫn là Firestore rules/App Check → cần publish `firestore.rules` và deploy `netlify.toml`.

## Giới tính + số đo
- `BodyMeasurementsForm.jsx`: thêm chọn Nam/Nữ/Khác; sửa lỗi form đọc số đo sai chỗ (`profile.height` thay vì `profile.bodyMeasurements.height`) nên mở lại luôn trống.
- `userService.saveGender`; affiliate ghép "nam/nữ" vào từ khoá.
- `PrivacyPolicyPage.jsx`: thêm mục 4a (affiliate, ghi lượt bấm, giới tính).

## Chưa làm trong lượt này
- Thẻ affiliate trong chat Hạ Vy và "outfit thiếu slot"; background function tạo outfit; thời tiết (Open-Meteo, cần xét giấy phép thương mại).
