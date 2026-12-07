# Báo cáo rà soát Lama Stylers

**Đối tượng:** `LamaStylers-patched.zip` (React 18/Vite, Netlify Functions, Firebase/Firestore, Cloudinary và các tích hợp AI).  
**Phạm vi:** kiểm kê chức năng; đọc mã frontend/backend/rules; rà soát bảo mật, độ tin cậy, khả năng tiếp cận; chạy build và các bộ test có trong dự án.  
**Giới hạn:** đây là rà soát snapshot ZIP, không phải review diff so với bản gốc. Không có cấu hình secrets/deployed environment nên không xác thực tích hợp dịch vụ thật. Chưa thực hiện kiểm thử tương tác trên Chrome, screen reader, thiết bị di động hay kiểm tra WCAG chính thức; nhận định accessibility chủ yếu từ mã tĩnh và các thay đổi chưa tương đương chứng nhận WCAG.

## Tóm tắt điều hành

Dự án là ứng dụng tủ đồ/thời trang có phạm vi sản phẩm khá rộng: xác thực, quản lý quần áo, phân tích AI, tạo/chỉnh outfit, yêu thích, tư vấn Ha Vy, phân tích phong cách, thông báo, thanh toán/credits, nhiệm vụ, mã quà tặng, affiliate, PWA và xuất/xóa dữ liệu. Đã áp dụng các sửa chữa mục tiêu cho xóa tài khoản, export dữ liệu, chống replay SePay, keyboard accessibility và CI; mã cũng có Firestore rules mặc định deny, xác thực token ở phần lớn API và test suite.

Tuy nhiên, **chưa nên phát hành trước khi đóng các rủi ro bảo mật/vận hành còn lại**. Bằng chứng xác minh mới nhất: `npm test` đạt 31 integration tests, `npm run test:unit` đạt 53 unit tests, `npm run build` thành công. Build vẫn tạo bundle JS chính khoảng **1,628 kB** (438.73 kB gzip) và phát cảnh báo chunk >500 kB. `npm audit --omit=dev` báo **22 advisory production (6 high, 16 moderate, 0 critical)**. Xóa tài khoản hiện trả lỗi nếu cleanup Firestore/Cloudinary bắt buộc thất bại; SePay đã được sửa dedup theo ID từng giao dịch. Còn tồn tại: ID token chưa revoke có thể hợp lệ tới hết hạn; giới hạn upload 10 MiB vẫn chưa được cưỡng chế server-side; và chưa xác minh behavior trên production/staging.

## Kiểm kê tính năng

| Khu vực | Tính năng nhìn thấy trong mã |
|---|---|
| Tài khoản | Email/password và Google sign-in, onboarding, route riêng tư |
| Tủ đồ | Thêm ảnh từ thư viện/camera, phân tích nhanh/chi tiết, phân loại/đo số đo, danh mục và xóa món đồ |
| Phối đồ | Sinh outfit bằng AI, chọn dịp, quota/credits, trạng thái job, chỉnh outfit, yêu thích, feedback |
| Trợ lý/phân tích | Ha Vy chat/gợi ý, phân tích phong cách và biểu đồ/trend |
| Tài khoản & tương tác | Trang chủ, thông báo, missions, badge credits, phản hồi, affiliate suggestions |
| Thanh toán/monetization | QR/MB Bank, SePay webhook, premium/credits, gift code, rewarded ads |
| Dữ liệu & vận hành | Export, xóa tài khoản/dữ liệu, yêu cầu xóa, Cloudinary cleanup, health endpoint, Sentry/Telegram/Resend tùy cấu hình |
| PWA | Manifest, service worker, prompt cài đặt, cache dữ liệu cục bộ hạn chế |

Đây là inventory từ source/README, không khẳng định tất cả luồng đã được chạy với credentials thật.

## Kết quả kiểm chứng

| Kiểm tra | Kết quả quan sát |
|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | Cài 370 packages; cảnh báo runtime hiện tại Node v22.23.4 không khớp yêu cầu package Node 20.x. |
| `npm run build` | Exit 0; bundle chính 1,628.28 kB (438.73 kB gzip); còn cảnh báo import tĩnh/động chồng lấn và chunk vượt 500 kB. |
| `npm run test:unit` | **14 files passed, 53 tests passed**, gồm 2 regression tests cho CSV. |
| `npm test` | **31 integration tests + 53 unit tests đạt** trong lần chạy hoàn tất cuối cùng. |
| SePay | Đã thêm `id` sự kiện, chống replay từng chuyển khoản (kể cả underpaid); 3 race/regression tests đạt trên Firestore Emulator. Mã fixture trước đó thiếu 1 ký tự so với regex 12 ký tự; đã sửa. |
| `npm audit --omit=dev` | Exit 1; 22 advisory: 6 high, 16 moderate, 0 critical. Không chạy cập nhật major tự động. |
| Chrome/Lighthouse/axe | Không có kết quả audit trình duyệt trong lần rà soát; không được diễn giải static review như chứng nhận WCAG. |

## Phát hiện ưu tiên cao

### Đã khắc phục trong snapshot rà soát — xóa tài khoản không còn trả thành công giả

**Vị trí:** `netlify/functions/deleteAccountData.js:43-50,136-168`; luồng client `src/services/authService.js:174-202`.

Các lỗi truy vấn/xóa được tổng hợp; bất kỳ cleanup bắt buộc nào thất bại sẽ trả `unavailable`, giữ tài khoản đăng nhập để retry. Ảnh Cloudinary được xóa trước khi xóa Firestore để còn public ID nếu bước media cleanup lỗi. Đây vẫn là thao tác đồng bộ có timeout 9 giây; khối lượng dữ liệu lớn cần chuyển sang job resumable.

**Khuyến nghị tiếp theo:** tạo deletion state/tombstone bền vững, ghi rõ tiến trình từng collection và retry idempotent cho trường hợp một số batch đã xóa trước khi batch sau lỗi.

### P1 — Token Firebase cũ có thể còn sử dụng được sau khi xóa tài khoản

**Vị trí:** `netlify/functions/lib/withAuth.js:74-76`.

ID token Firebase đã phát hành có thể tiếp tục hợp lệ tới khi hết hạn nếu endpoint chỉ gọi `verifyIdToken(token)` mà không kiểm tra revoked/deletion state. Việc xóa user trên Authentication không đảm bảo mọi API custom chặn ngay token cũ.

**Khuyến nghị:** đặt tombstone/trạng thái deletion trước cleanup và kiểm tra ở middleware mutation; cân nhắc revoke refresh tokens và kiểm tra revoked token ở các luồng nhạy cảm. Thêm test gọi API bằng token chưa hết hạn sau khi bắt đầu xóa.

### P1 — Giới hạn 10 MiB chưa được áp ở phía nhận ảnh

**Vị trí:** `netlify/functions/getCloudinarySignature.js:40-59`.

API trả `maxBytes` như metadata cho client nhưng chữ ký upload không thực thi ngưỡng này. Người dùng có thể bỏ qua client để gửi file quá lớn, gây tốn dung lượng/chi phí.

**Khuyến nghị:** dùng upload preset/policy server-side có giới hạn byte và MIME, hoặc proxy upload có kiểm tra kích thước. Xác minh enforcement bằng request vượt ngưỡng tới endpoint thật trước deploy.

## Phát hiện mức trung bình

### M2 — Export dữ liệu cá nhân thiếu một số nhóm dữ liệu liên quan

**Vị trí:** `netlify/functions/exportUserData.js:169-215`.

Đã bổ sung feedback người dùng vào JSON/CSV. CSV nay quote mọi field, escape dấu quote và thêm prefix an toàn trước chuỗi có thể bị spreadsheet diễn giải là công thức. Có unit tests cho trường hợp này.

**Khuyến nghị còn lại:** test integration với dữ liệu feedback thật trong Firestore Emulator và đối chiếu toàn bộ collection với Privacy Policy/data map.

### M2 — Một số tương tác giao diện không hoạt động bằng bàn phím/thiếu tên trạng thái

**Vị trí tiêu biểu:** `src/pages/HomePage.jsx`; `src/components/outfits/OutfitFeedbackBar.jsx:60-62`; `src/components/outfits/OutfitEditor.jsx:150-155`.

Ba card điều hướng HomePage đã đổi sang `<button>`; global focus-visible được thêm; bottom navigation có accessible label và aria-current. Các tương tác khác ở feedback/outfit editor và modal cần tiếp tục rà soát.

### M2 — Modal và overlay chưa có hành vi dialog đầy đủ

**Vị trí tiêu biểu:** `src/components/wardrobe/AddClothingModal.jsx:351-359`; `src/pages/WardrobePage.jsx:222-242,256-281`; nhiều dialog khác ở Settings/OutfitEditor.

Rà soát source cho thấy các lớp overlay dạng modal thiếu một số phần thường cần cho dialog: tên/role dialog rõ ràng, đưa focus vào, giữ focus trong, trả focus khi đóng, xử lý Escape và ngăn tương tác nền. Tác động lớn với người dùng bàn phím/screen reader.

**Khuyến nghị:** dùng `<dialog>` hoặc dialog primitive đã được kiểm thử; thêm tên liên kết bằng `aria-labelledby`, focus management và test thao tác keyboard.

### M2 — Nhãn form và lỗi chưa gắn với control một cách nhất quán

**Vị trí tiêu biểu:** `src/pages/AuthPage.jsx:169-195`; `src/components/wardrobe/AddClothingModal.jsx:538-574`; `src/components/wardrobe/CategoryClothingForm.jsx:64-102`.

Một số `<label>` không có `htmlFor`/id tương ứng và không bọc input, khiến tên trường có thể không được đọc bởi công nghệ hỗ trợ. Trạng thái lỗi/yêu cầu nhập chưa nhất quán về `aria-invalid`, `aria-describedby` và vùng live.

**Khuyến nghị:** liên kết label-control; báo required/error bằng text và thuộc tính ARIA; đưa focus đến lỗi đầu tiên sau submit.

### M2 — Focus indicator và contrast chưa được bảo đảm đồng đều

**Vị trí:** `src/styles/global.css:54-57,116-127`; `src/pages/AuthPage.jsx:16-17`; màu accent/muted ở `global.css:27,74-99,137`.

Global stylesheet nay có `:focus-visible` 3px và nút chính chuyển sang sắc tím có tương phản cao hơn. Tuy nhiên, một số component có inline styles/định nghĩa focus riêng và chữ muted nhỏ vẫn cần đo contrast theo cặp màu thực tế.

**Khuyến nghị:** đo màu toàn app ở trạng thái hover/disabled/error; kiểm tra focus order và không để sticky bottom navigation che focus.

### M2 — Tuyên bố offline/PWA rộng hơn khả năng cache hiện có

**Vị trí:** `public/sw.js:1-30`; `src/services/offlineCache.js:27-107`; `src/pages/WardrobePage.jsx:34-57`; `src/pages/OutfitsPage.jsx:69-100`.

Service worker cache shell HTML nhưng không precache JS/CSS bundle hoặc ảnh; dữ liệu IndexedDB chỉ được sử dụng trong một số màn hình. Lần mở lạnh khi offline có thể không tải được bundle và ảnh; đây không phải trải nghiệm offline đầy đủ.

**Khuyến nghị:** hoặc triển khai/test precache và cache có phiên bản, chiến lược bảo vệ dữ liệu riêng tư; hoặc ghi rõ giới hạn offline trong UI/install prompt.

### M2 — Bundle chính lớn, có thể làm chậm tải ban đầu

**Bằng chứng:** kết quả `npm run build`: bundle chính 1,628.04 kB, gzip 438.70 kB; Vite phát cảnh báo chunk >500 kB và import Firebase bị static/dynamic lẫn lộn.

**Khuyến nghị:** lazy-load routes và tính năng nặng (biểu đồ, phân tích, payment/settings), rà soát manual chunks; đo LCP/INP trên mobile thực tế trước/sau. Build thành công không đồng nghĩa hiệu năng đạt yêu cầu.

## Mức thấp / cải thiện chất lượng

- **Node engine lệch môi trường kiểm thử:** package yêu cầu `20.x`, môi trường audit chạy Node `22.23.4`; CI/production nên khóa đúng Node 20 hoặc kiểm tra tương thích có chủ đích.
- **Phản hồi lỗi Home:** `src/pages/HomePage.jsx:16-29` chỉ log lỗi tải dữ liệu; cần trạng thái lỗi và nút thử lại để tránh giao diện trống/khó hiểu.
- **Trang Privacy Policy còn TODO:** `src/pages/PrivacyPolicyPage.jsx:7` có `phone: ''`; cần kiểm tra nội dung pháp lý/liên hệ thực tế trước khi công bố.
- **Dynamic import cảnh báo:** build nêu Firestore/Firebase/Toast được import tĩnh lẫn động, khiến chia chunk dự kiến không hiệu quả.
- **Reduced motion:** có CSS `prefers-reduced-motion` (`src/styles/global.css:531+`), đây là điểm tốt; nên kiểm thử hiệu ứng transform/pulse/aurora để chắc chắn giảm chuyển động thực sự.

## Điểm làm tốt

- Firestore rules có chính sách mặc định từ chối truy cập, và giới hạn chỉnh sửa các trường nhạy cảm của user doc.
- Hầu hết serverless API đi qua lớp auth chung xác thực Firebase ID token, dùng UID đã xác minh và kiểm tra phương thức/CORS.
- Các luồng gift code, thanh toán/webhook và quota có sử dụng Firestore transaction/idempotency nhằm giảm race condition.
- Có nhiều unit tests cho logic credits, receipt, validation outfit, ảnh MIME, quota, RAG và timeout AI.
- Có Error Boundary, trạng thái online, thông báo offline, skeleton và reduced-motion rule.
- Dự án có tài liệu deploy, checklist migration, security rules và cấu hình CSP/security headers; cần giữ chúng đồng bộ với hành vi thực tế.

## Kế hoạch khắc phục đề xuất

1. Chặn mutation bằng tombstone khi xóa và chuyển cleanup dài sang job có retry bền vững.
2. Cưỡng chế upload size/MIME phía server; kiểm tra token revoked/deletion state.
3. Hoàn thành dialog/keyboard/form labeling và kiểm tra contrast, sau đó chạy axe/Lighthouse cùng NVDA và zoom 200%.
4. Tách bundle theo routes/tính năng và so sánh LCP/INP trên mạng/thiết bị tầm trung.
5. Xử lý advisory theo từng package/đường ảnh hưởng, ưu tiên high; nâng cấp từng nhóm và chạy đủ CI.
6. Xác thực secrets, CORS, webhook, upload limits và privacy policy trên staging trước release.

## Kết luận

**Verdict: Request changes trước khi phát hành.** Unit/integration suites và build đạt trong sandbox, nhưng dependency audit còn 6 high, giới hạn upload chưa được enforce server-side, và chưa kiểm thử rendered accessibility/production integrations. Không thể kết luận đạt WCAG hay production readiness chỉ từ các kiểm tra này.


## Bổ sung: dependency security audit

`npm audit --omit=dev --json` kết thúc với exit code 1 và ghi nhận **22 advisory ở dependencies production: 6 high, 16 moderate, 0 critical**. Các package được báo gồm `firebase` / `@firebase/firestore` / `@grpc/grpc-js` / `undici` (một số mức high), `adm-zip` (high), cùng `firebase-admin`, `react-router` / `react-router-dom`, `gaxios` và các package con khác (moderate). Đây là advisory từ dependency tree theo lockfile tại thời điểm audit; kết quả không tự chứng minh từng đường code dễ khai thác trong ứng dụng.

**Khuyến nghị:** rà soát `npm audit` đầy đủ theo từng advisory/CVE và mức phơi lộ thực tế; cập nhật các package trực tiếp trong phạm vi semver trước, sau đó đánh giá các cập nhật major có breaking changes; regenerate/commit lockfile và chạy build + unit + integration tests. Ưu tiên điều tra các high liên quan Firebase/Firestore/gRPC/undici và `adm-zip`; không áp dụng `npm audit fix --force` một cách mù quáng.


## Các sửa đổi đã áp dụng trực tiếp

- `netlify/functions/deleteAccountData.js`: không còn bỏ qua lỗi cleanup bắt buộc; cleanup media được thực hiện trước khi xóa Firestore để public IDs còn khả năng retry.
- `netlify/functions/exportUserData.js`: thêm feedback vào JSON/CSV; quote/escape CSV fields và trung hòa giá trị có thể bị diễn giải là spreadsheet formula.
- `netlify/functions/sepayWebhook.js`: dùng ID giao dịch SePay (`id`) làm khóa idempotency độc lập với order code; ghi dấu xử lý trong cùng Firestore transaction cả khi khoản thanh toán chưa đủ. Theo tài liệu SePay, ID này giữ nguyên qua retry/replay, còn mỗi giao dịch riêng có ID riêng.[1]
- Test credits được đồng bộ với `already_claimed`; SePay tests dùng ESM import Vitest, khóa giao dịch hợp lệ 12 ký tự và ephemeral RSA service account cho test.
- `.github/workflows/ci.yml`: dùng `npm ci`, cache npm, chạy integration tests; giới hạn permission ở `contents: read`, hủy CI cũ cùng ref và đặt timeout 20 phút.
- UI: thêm focus-visible toàn cục, landmark/current-page state cho bottom navigation và native button cho các card điều hướng Home.

Chưa có test chuyên biệt cho lỗi Firestore/Cloudinary trong account deletion; cần bổ sung trước khi xem luồng này đã được kiểm chứng đầy đủ. Thay đổi CSV có unit coverage nhưng chưa có end-to-end export qua emulator.

## Đánh giá UI/UX và đề xuất redesign chi tiết

### Đọc thiết kế hiện tại

Sản phẩm là mobile-first wardrobe + AI stylist. Giao diện hiện dùng nền tím đen, card nổi, accent tím/hồng, tiêu đề Playfair Display và body Inter. Tinh thần thời trang/premium đã hiện diện, nhưng nhiều màn hình dùng inline style, màu sắc/spacing thiếu nhất quán, emoji làm vai trò icon và nội dung Home thiên về các lối tắt thay vì hành động tiếp theo. Trang chủ tải outfit/tủ đồ song song nhưng khi lỗi chỉ ghi console; người dùng không thấy trạng thái lỗi hay nút thử lại. Bottom nav có sáu tab, có thể quá dày trên màn hình nhỏ.

### Hướng đề xuất — “Editorial wardrobe studio” (redesign preserve)

Giữ tên Lama Stylers, dark plum palette, chất editorial và toàn bộ URL/contract hiện có. Chuyển từ “nhiều card cùng độ nổi” sang bố cục tạp chí thời trang có hierarchy rõ: một hành động chủ đạo mỗi viewport, ảnh quần áo/outfit làm nội dung chính, các công cụ thứ cấp giảm độ tương phản. Không thêm tính năng hoặc dữ liệu giả. Logo và ảnh sản phẩm thật nên là tài sản đầu tiên được giữ; nếu thiếu hình, dùng placeholder trung thực thay vì dựng ảnh giả.

**Design read:** responsive consumer styling app; người dùng chủ yếu thao tác trên điện thoại; ngôn ngữ hình ảnh editorial ấm, thời trang nhưng không phô trương; chế độ preserve, mức độ khác biệt thị giác vừa phải, motion thấp, mật độ thông tin thấp-vừa, phụ thuộc cao vào ảnh wardrobe thật. Mục tiêu đầu là clarity và hoàn tất luồng styling, không tái định vị thương hiệu.

**Design tokens đề xuất (để thử nghiệm, không phải thay đổi đã triển khai):** nền sâu `#110D17`, surface `#1D1725`, elevated `#282033`; lilac brand `#A78BFA`, lilac mạnh `#8B5CF6`; primary text `#F5F1F7`, secondary `#C4BACB`, muted đủ contrast tối thiểu; trạng thái rose/gold/green chỉ dùng khi mang ý nghĩa. Display serif Playfair Display giữ lại cho editorial headline, body chuyển về system sans/Inter hiện có; 8px spacing scale (4px cho micro spacing), radius 12px field/16px card/24px feature panel, một shadow mềm cho overlay. Chuyển token màu/spacing thành CSS variables, tránh inline literal rải rác. Đo contrast từng cặp thực tế trước khi chốt.

### Cấu trúc điều hướng và màn hình

1. **Trang chủ / “Hôm nay”**: chào ngắn gọn; một primary CTA “Tạo outfit”; daily prompt/cơ hội styling chỉ hiện nếu có dữ liệu; preview outfit gần nhất; tóm tắt tủ đồ nhỏ. Khi wardrobe rỗng, một empty state hướng người dùng thêm món đồ, không trình bày bốn module cạnh tranh.
2. **Tủ đồ**: bộ lọc danh mục/mùa/màu dạng filter chips có trạng thái được đọc; grid ảnh 2 cột trên mobile; search/sort ở hàng cố định; nút “Thêm món đồ” rõ. Item detail có ảnh lớn, thuộc tính đã phân tích, chỉnh sửa và xóa trong menu an toàn.
3. **Thêm quần áo**: chọn camera/gallery → preview + crop/rotate → xác nhận category/color/season do AI đề xuất → lưu. Luôn cho phép sửa kết quả, hiển thị progress/error/retry; nêu rõ ảnh nào được tải lên và trạng thái đang xử lý.
4. **Tạo outfit**: bước 1 chọn dịp/mùa/ưu tiên; bước 2 xem kết quả; bước 3 lưu/đánh giá/thử gợi ý khác. Thông tin credits/quota xuất hiện ngay trước khi phát sinh lượt dùng; không ẩn chi phí trong Settings. Loading có thể hủy, lỗi có nút retry, kết quả rỗng giải thích lý do và đường lui.
5. **Outfit và yêu thích**: preview lớn, ít chrome; chips mô tả từng item; feedback like/dislike bằng controls có label và pressed state; saved state được xác nhận bằng toast/live region. Giữ route `/outfits` và `/favorites`.
6. **Phân tích phong cách**: mở bằng insight tóm tắt và ngày cập nhật; biểu đồ chỉ xuất hiện khi dữ liệu đủ; giải thích đơn vị/phạm vi, có empty state hướng tới thêm ảnh. Không giả lập insight nếu dịch vụ AI chưa chạy.
7. **Thông báo/Settings**: chuyển sang khu vực “Thêm” nếu thử nghiệm cho thấy sáu tab gây chật; giữ nguyên route và link truy cập. Settings nhóm tài khoản, riêng tư/xuất/xóa, thanh toán/credits và hỗ trợ; thao tác xóa tài khoản dùng confirm dialog có giải thích hậu quả.
8. **Ha Vy**: chat bubble hiện tại cần tránh che CTA/navigation; chuyển thành entry point gọn có dismiss, keyboard accessible, trạng thái focus và reduced-motion.

### Responsive, trạng thái và accessibility

Mobile ưu tiên 320–430 CSS px, lưới ảnh co giãn, safe-area inset cho bottom nav, tap targets mục tiêu 44px. Tablet/desktop dùng content max-width khoảng 1120px, sidebar hoặc top-level rail thay cho bottom bar, grid 3–4 cột. Ở zoom 200% không khóa chiều rộng; text tăng kích thước không bị cắt. Mỗi trang cần đủ loading/skeleton, success, empty, offline, error/retry và disabled. Dialog phải có tên, focus entry/return, Escape, ngăn nền tương tác; form có label liên kết, `aria-invalid`/`aria-describedby`; trạng thái lựa chọn không chỉ dựa màu. Có skip link, reduced motion và kiểm tra focus không bị nav cố định che. Xác minh bằng axe/Lighthouse và NVDA keyboard pass, không tuyên bố WCAG đạt trước khi đo.

### Kế hoạch triển khai theo pha

- **Pha 0 — nền tảng (1 sprint):** inventory token/component; loại bỏ literal màu/spacing trùng; chuẩn hoá button/input/chip/card/dialog; bổ sung trạng thái Home loading/error và test bàn phím.
- **Pha 1 — luồng cốt lõi (1–2 sprint):** prototype và usability test Home → add garment → generate outfit → save; thực hiện trước trên feature flag hoặc route hiện tại, giữ URLs/contracts. Đo completion rate, time-to-first-outfit, upload success/error, AI retry, save rate.
- **Pha 2 — wardrobe/insights (1 sprint):** chuyển grid, filters, item detail, style analysis theo cùng system; đối chiếu ảnh thật và empty states.
- **Pha 3 — account/payment polish:** Settings, credits/pricing clarity, delete/export confirmation, notification density; usability review trên thiết bị di động.
- **Pha 4 — rollout:** thử nghiệm nội bộ, 5–8 người dùng đại diện, sửa vấn đề keyboard/contrast/flow, rollout dần và theo dõi funnel; rollback bằng feature flag nếu lỗi.

Không áp redesign visual overhaul vào source trong tác vụ này; đây là proposal giữ brand và route contracts để người dùng duyệt trước khi triển khai.

## Tối ưu hiệu năng

Build chứng minh bundle chính 1.63 MB minified/438.73 kB gzip. Nên ưu tiên tách code theo route với `React.lazy`/`Suspense` cho Style Analysis, Settings, Notifications, payment dialogs và các tính năng AI; xác định import static nào làm Firebase/Toast bị kéo vào entry chunk trước khi thêm `manualChunks`. Không lặp Firebase initialization hoặc dùng dynamic import giả khi package vẫn bị import tĩnh ở nơi khác. Đo bundle analyzer và RUM LCP/INP/CLS trên mobile thật, đặt budget CI sau khi có baseline.

Tách ảnh thumbnail và ảnh gốc, responsive `srcset`, lazy-load dưới fold, nén ảnh phía client và xác minh Cloudinary transformation/format. Giới hạn danh sách dài bằng pagination hoặc virtualized grid nếu số món lớn. Home nên dùng truy vấn có giới hạn/sort và trạng thái lỗi nhìn thấy; tránh tải toàn bộ wardrobe/outfits chỉ để hiển thị số lượng/1 outfit gần đây. Cache data theo UID có TTL và invalidate rõ khi mutation; không cache dữ liệu nhạy cảm trong service worker dùng chung. Giữ `prefers-reduced-motion`, tránh animation chạy liên tục.

## Tăng cường bảo mật

1. **Ưu tiên advisory:** 22 production advisories (6 high, 16 moderate) đã tái kiểm tra. Triage theo CVE, package path và reachable code; cập nhật từng dependency trực tiếp trước, sau đó nâng major theo nhóm có regression tests; không dùng `npm audit fix --force` mù quáng. Theo dõi SBOM/Dependabot và fail CI cho high exploitable sau khi thiết lập quy trình exception.
2. **Auth sau xóa:** tombstone account trước cleanup; middleware mutation từ chối UID tombstoned; revoke refresh tokens và kiểm tra token revocation nơi phù hợp; test token cũ. Lưu ý `verifyIdToken(..., true)` có thêm chi phí, nên benchmark.
3. **Upload:** cưỡng chế byte size/MIME/dimension ở service nhận; quota theo UID/IP; chống content-type giả bằng kiểm tra signature; giới hạn Cloudinary folder/asset type, time-bound signature và dọn asset orphan. Không coi check client là security boundary.
4. **Webhook thanh toán:** SePay `id` làm unique event key (đã triển khai); kiểm thử missing/invalid ID, sai amount, transferType, account mismatch, replay, signature timestamp, retry sau timeout. Đảm bảo API response đúng contract SePay khi production config hoạt động; theo docs SePay, mọi retry cùng giao dịch dùng lại `id`, nên event-level idempotency là chìa khóa.[1]
5. **Secrets và logging:** xoay secrets khi nghi ngờ lộ; giữ secrets trong Netlify/GitHub Secret store, không log token/signature/body hoặc PII. Kiểm tra CSP, CORS allowlist, webhook IP allowlist với proxy header tin cậy và rate limit. Review quyền Firestore rules bằng emulator tests.
6. **Xóa dữ liệu:** retryable deletion job, progress record TTL, idempotent Cloudinary cleanup, audit log tối thiểu không ghi dữ liệu nhạy cảm; đối chiếu dữ liệu export/delete với privacy notice.

## Đánh giá workflow/automation

Không tìm thấy workflow n8n export; vận hành hiện tại dùng GitHub Actions, Netlify Functions và có thêm Cloudflare Worker thay thế cho cron. CI đã được cải thiện: lockfile qua `npm ci`, cache, build/unit/integration emulator, `contents: read`, hủy run cũ cùng ref, timeout. Điểm còn thiếu là pin action theo SHA (hoặc Dependabot kiểm soát), timeout/caching Node engine nhất quán, kiểm tra lint/type/security scan, artifact retention, matrix Node 20 đúng package engine, thông báo failure rõ ràng và branch protection bắt buộc CI xanh. Hiện sandbox là Node 22 trong khi package khai báo Node 20; CI setup Node 20 mới là môi trường chuẩn cần xác nhận trong workflow run thật.

Cleanup được thiết kế đúng hướng: endpoint POST secret-protected; các bước độc lập tiếp tục chạy khi một bước lỗi; kết quả trả 500 nếu có lỗi để scheduler biết thất bại; TTL Firestore lo dọn một số collection. Tuy nhiên cả `.github/workflows/cleanup-cron.yml` và `cf-workers/cleanup-cron.js` có thể gọi cùng endpoint. Cần chọn một scheduler chính thức, tắt hẳn scheduler còn lại, hoặc thêm Firestore distributed lock để tránh chạy đồng thời. GitHub cron có thể chạy trễ và schedule có thể bị disable theo điều kiện nền tảng; hiện không thấy explicit alert/durable retry policy. Đề xuất thêm timeout/retry backoff có giới hạn, correlation/run ID, metric số record scan/delete, alert khi 500 hoặc run vắng mặt, dry-run cho bulk cleanup và kiểm thử idempotency. Đảm bảo không ghi secret trong logs. Với payment webhook, phản hồi xử lý nên nhanh; cân nhắc queue/outbox nếu nghiệp vụ/timeout tăng, nhưng phải bảo đảm event dedup trước mọi side effect.

**Kết luận workflow:** mức nền tảng khá, nhưng chưa tối ưu vận hành production hoàn toàn. CI sau sửa đáng tin hơn; scheduler duplication, retry/alert và visibility là ưu tiên tiếp theo. Không cần chuyển sang n8n chỉ vì gọi một endpoint theo lịch; GitHub Actions/Cloudflare phù hợp hơn nếu chọn duy nhất một runtime và vận hành có monitoring.

## Tham chiếu

[1]: https://developer.sepay.vn/en/sepay-webhooks/tich-hop-webhook "SePay webhook integration guide"
