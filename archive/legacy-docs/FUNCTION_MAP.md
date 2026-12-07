# Map 36 Netlify Functions — Firebase Admin → Supabase service_role

Nguyên tắc đổi chung cho mọi function:
1. `require('./lib/firebaseAdmin')` → `require('./lib/supabaseAdmin')`
2. `require('./lib/withAuth')` → giữ nguyên tên file, nhưng dùng file `withAuth.supabase.js` trong gói này (đã đổi verify token sang Supabase).
3. `admin.firestore().collection('X').doc(id).get()` → `supabase.from('x').select('*').eq('id', id).single()`
4. `admin.firestore().collection('X').where(...).get()` → `supabase.from('x').select('*').eq(...).order(...)`
5. `admin.auth().verifyIdToken` → đã làm trong `withAuth`, function chỉ dùng `request.auth.uid`.
6. `admin.firestore.FieldValue.serverTimestamp()` → bỏ, DB tự điền `now()`.
7. `db.runTransaction(...)` → dùng Supabase RPC / `supabase.rpc('add_credits', ...)` cho credits, hoặc update có điều kiện. Các transaction phức tạp (SePay, gift code) cần viết lại bằng Postgres transaction qua RPC — xem ghi chú từng function dưới đây.
8. Field names: đổi theo `FIELD_MAP.md` (camelCase → snake_case).

## Bảng đổi từng function

| Function cũ | Mức đổi | Ghi chú |
|---|---|---|
| `health.js` | Nhẹ | Đổi check Firebase → check Supabase: `supabase.from('profiles').select('id').limit(1)`. Không lộ env. |
| `getAccountStatus.js` | Nhẹ | **Đã có file mẫu trong gói này.** |
| `bootstrapUserDoc.js` | **XÓA** | Trigger `handle_new_user()` làm thay. File mẫu chỉ để tương thích 2 tuần. |
| `getWardrobe.js` | Nhẹ | `clothing_items` where `user_id`, `deleted_at is null`, order `created_at desc`. |
| `getNotifications.js` | Nhẹ | `notifications` where `user_id`, order `created_at desc`, limit 50. |
| `getOutfitGenerationJob.js` | Nhẹ | `outfit_generation_jobs` where `id = jobId`, check `user_id = uid`. |
| `getGenerationCreditsStatus.js` | Nhẹ | Đọc `profiles.credits` + `rate_limits` theo uid. |
| `getCloudinarySignature.js` | Không đổi | Không dùng Firebase. Giữ nguyên. |
| `getWeather.js` | Không đổi | Không dùng Firebase. Giữ nguyên (hoặc đổi sang Open-Meteo, xem kế hoạch free). |
| `getAffiliateSuggestions.js` | Nhẹ | Đọc `affiliate_clicks` / `profiles` thay Firestore. |
| `affiliateClick.js` | Nhẹ | Insert `affiliate_clicks`. |
| `go.js` | Không đổi | Redirect, không dùng Firebase. |
| `analyzeClothing.js` | Vừa | Đọc `clothing_items` / `profiles` để check quota, ghi kết quả AI. Đổi `admin.firestore()` → `supabase`. |
| `enhanceClothingAnalysis.js` | Vừa | Như trên. |
| `generateOutfits.js` | Vừa | Tạo job trong `outfit_generation_jobs`, check `generation_locks` (insert `id = 'generate:<uid>'`, xử lý conflict = already-exists). |
| `generateOutfits-background.js` | Vừa | Đọc job, gọi Gemini, insert `outfits`, update job status. Đổi transaction Firestore → update từng bước + idempotency bằng `status`. |
| `editOutfit.js` | Vừa | Đọc `outfits` + `clothing_items`, insert outfit mới với `root_outfit_id`. |
| `havySuggestOutfit.js` | Vừa | Check `havy_quota` (upsert `user_id + date_key`, count + 1). |
| `generateStyleInsight.js` | Vừa | Đọc `clothing_items`, ghi `style_history` (upsert `user_id + month`). |
| `removeBackground.js` | **CẮT** | FAL trả phí, đã cắt trong kế hoạch free. Không migrate. |
| `uploadImage.js` | **XÓA** | Đã deprecated ở bản cũ. Không migrate. |
| `deleteImage.js` / `deleteImages.js` | Nhẹ | Xóa Cloudinary + update `clothing_items.image_url = null` / soft-delete. |
| `deleteClothing.js` | Nhẹ | Soft-delete: `deleted_at = now()`, `expires_at = now() + 30 ngày`. |
| `grantCredits.js` | Vừa | Dùng RPC `add_credits(uid, amount)` (đã có trong `01_schema.sql`). Không dùng transaction Firestore. |
| `grantBonusGeneration.js` | Vừa | Như grantCredits, insert `bonus_grants`. |
| `missions.js` | Vừa | Đọc `profiles.mission_claims` (jsonb), update bằng `supabase.from('profiles').update({ mission_claims })`. |
| `redeemGiftCode.js` | Vừa | Check `gift_code_attempts` (rate limit), `gift_code_usage` (unique user+code), update `profiles.is_premium` bằng service_role. Cần chống double-redeem bằng unique constraint (đã có). |
| `sendFeedback.js` | Nhẹ | Insert `feedbacks`, check `feedback_attempts` theo IP. |
| `submitOutfitFeedback.js` | Nhẹ | Upsert `outfit_feedback` (unique user+outfit), update `outfits` nếu cần. |
| `sendOutfitCreatedEmail.js` | **ĐÃ XÓA 2026-11-29** | Resend đã gỡ theo yêu cầu — thay bằng thông báo trong app. |
| `sepayWebhook.js` | Vừa | **Cẩn thận nhất.** Idempotency: insert `processed_webhooks` với `id = sepay id`, nếu conflict thì trả `already_processed`. Update `transactions` status, update `profiles.is_premium` + `credits`. Dùng RPC transaction Postgres nếu cần atomic. Test bằng SePay test webhook trước khi public. |
| `exportUserData.js` | Vừa | Đọc tất cả bảng của user, trả JSON. Đổi từng `collection().where().get()` → `supabase.from().select().eq('user_id')`. |
| `deleteAccountData.js` | Vừa | **Đã có file mẫu trong gói này.** |
| `cleanupTrigger.js` | Vừa | Xóa `rate_limits` / `pending_uploads` / `clothing_items` đã quá `expires_at`, dùng `delete().lt('expires_at', now)`. Giữ `CLEANUP_SECRET` check. |
| `notifyDeletionRequest.js` | Nhẹ | Insert `deletion_requests`, gửi Telegram. |
