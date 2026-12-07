# Lama Stylers — Production fixes handoff

## Trạng thái production

Các chỉnh sửa trong source chưa được triển khai lên production. Theo lần kiểm tra Netlify trước đó, site `lama-stylers-yqpj` vẫn ở deploy cũ `6b04a5c2ee8f5c57f8d4fe94`; API Netlify trả HTTP 404 khi thử ghi biến môi trường và deploy source, còn trình duyệt cloud chỉ hiển thị trang trống. Chưa có kênh ghi/deploy hợp lệ để cập nhật production. Không redeem gift code, sửa hồ sơ người dùng, gọi cleanup endpoint hay xử lý SePay.

`GIFT_CODES_ALLOW_DEV=false` đã được xác nhận trong lần kiểm tra trước. Khi cấu hình `GIFT_CODES_JSON` trên Netlify, dùng scope Production/Functions và JSON đã được duyệt:

```json
{"3DAYS":{"label":"Premium 3 ngày","type":"timed","days":3,"credits":100,"maxUses":100},"lamaForever":{"label":"Premium Forever","type":"lifetime","credits":10000,"maxUses":1000}}
```

Sau khi cập nhật biến, cần tạo production deploy để Netlify Functions nhận cấu hình. Gift code cấp credits một lần khi redeem thành công; thay cấu hình không cộng bù credits cho người đã redeem trước đó.

## Sửa đổi source trong lượt này

- Credit balance trong `users/{uid}.credits` được xem riêng với quota lượt AI. `createCreditBalance` cung cấp ledger đồng bộ để kiểm tra/trừ lượt lạc quan, tránh phụ thuộc giá trị trả về bất đồng bộ của React `setState`; Premium không bị trừ quota ứng dụng.
- `refreshProfile` đọc trực tiếp từ Firestore server; sau redeem, client đồng bộ lại profile/entitlement, hiển thị tổng credit server trả về và cảnh báo rõ nếu trạng thái Premium chưa xác nhận. Credit badge tiếp tục hiện số dư ngay cả khi profile Premium.
- `redeemGiftCode` trả tổng credits sau commit. Lỗi đọc tổng sau commit không biến giao dịch đã ghi thành thất bại. Test Emulator xác nhận `lamaForever` cấp 10.000 credits và lifetime Premium; không chạy trên tài khoản production.
- Premium entitlement vẫn dựa trên `isPremium`; đồng bộ lại profile giúp tính năng cá nhân bị khóa bằng entitlement (bao gồm nhập API key riêng trong Settings) nhận trạng thái mới sau redeem. GiftCodeInput giữ nguyên mount qua thay đổi trạng thái để không làm mất trạng thái/kết quả trong lúc UI chuyển nhánh.
- Feedback được lưu server-side vào Firestore qua Admin SDK; Telegram chỉ là relay tùy chọn. Client gọi endpoint một lần và chỉ xác nhận theo trạng thái lưu/gửi thực tế.
- Hạ Vy kiểm tra finish reason và dấu kết câu; câu trả lời có dấu hiệu bị cắt sẽ bị loại để thử provider khác thay vì hiển thị câu dở. System prompt yêu cầu trả lời trực tiếp, đầy đủ và nêu rõ khi câu hỏi thời tiết cần dữ liệu thời gian thực.

## Verification

- `npm run test:unit`: **26/26** tests passed.
- `npm run build`: passed. Vite vẫn báo warning về dynamic/static imports trùng lặp và chunk ứng dụng lớn hơn 500 kB; không phải build error.
- `node --check` trên 5 file backend/helper liên quan: passed.
- Firestore Emulator subset (`firestoreRules`, `redeemGiftCodeRace`, `sendFeedbackPersistence`): **27/27** tests passed.
- Lệnh đầy đủ `npm run test:integration` có 27 test pass nhưng suite `sepayWebhookRace.test.js` không load được vì dùng `require('vitest')` từ CommonJS; Vitest yêu cầu import ESM. Không sửa hoặc gọi SePay.
- Không có hành vi production nào được xác minh sau các sửa đổi vì source chưa deploy.
