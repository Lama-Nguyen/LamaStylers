# Map field — Firestore (camelCase) → Postgres (snake_case)

Đổi ở mọi chỗ đọc/ghi profile, clothing_items, outfits, notifications, transactions.
Tìm trong code bằng: `profile.isPremium`, `profile.premiumExpiry`, `userId`, `createdAt`, `isRead`, `isFavorite`, `imageUrl`, `imagePublicId`, `deletedAt`, `rootOutfitId`, `wornCount`, `lastWornAt`.

| Firestore / code cũ | Supabase / Postgres | Ghi chú |
|---|---|---|
| `users/{uid}` | `profiles`, `id` = auth.users id | `id` là uuid, không phải Firebase uid |
| `profile.isPremium` | `profile.is_premium` | boolean |
| `profile.premiumExpiry` (Timestamp) | `profile.premium_expiry` (timestamptz / ISO string) | `new Date(ms).toISOString()` thay `Timestamp.fromMillis` |
| `profile.premiumSource` | `profile.premium_source` | |
| `profile.premiumPackage` | `profile.premium_package` | |
| `profile.premiumActivatedAt` | `profile.premium_activated_at` | |
| `profile.credits` | `profile.credits` | giữ nguyên tên |
| `profile.lastCreditDate` | `profile.last_credit_date` | date |
| `profile.firstUploadCredited` | `profile.first_upload_credited` | |
| `profile.missionClaims` | `profile.mission_claims` | jsonb |
| `profile.bodyMeasurements` | `profile.body_measurements` | jsonb |
| `profile.avatarUrl` | `profile.avatar_url` | |
| `profile.avatarPublicId` | `profile.avatar_public_id` | |
| `profile.userGeminiKey` | **XÓA** — chỉ lưu localStorage | Xem apiKeyService.supabase.js |
| `profile.gender` | `profile.gender` | giữ nguyên |
| `profile.lastActiveAt` | `profile.last_active_at` | |
| `profile.createdAt` / `updatedAt` | `created_at` / `updated_at` | timestamptz, tự sinh |
| `clothing_items.userId` | `user_id` | uuid |
| `clothing_items.imageUrl` | `image_url` | |
| `clothing_items.imagePublicId` | `image_public_id` | Cloudinary, Phase 1 |
| `clothing_items.storagePath` | `storage_path` | Phase 2 |
| `clothing_items.display_name` | `display_name` | đã snake_case từ trước |
| `clothing_items.custom_type` | `custom_type` | đã snake_case |
| `clothing_items.analysisType` | `analysis_type` | |
| `clothing_items.enhancedMetadata` | `enhanced_metadata` | jsonb |
| `clothing_items.createdAt` | `created_at` | |
| `clothing_items.deletedAt` | `deleted_at` | null = còn dùng |
| `clothing_items.expiresAt` | `expires_at` | |
| `outfits.userId` | `user_id` | |
| `outfits.rootOutfitId` | `root_outfit_id` | uuid, FK tự tham chiếu |
| `outfits.isFavorite` | `is_favorite` | |
| `outfits.wornCount` | `worn_count` | |
| `outfits.lastWornAt` | `last_worn_at` | |
| `outfits.createdAt` | `created_at` | |
| `notifications.userId` | `user_id` | |
| `notifications.isRead` | `is_read` | |
| `notifications.createdAt` | `created_at` | |
| `transactions.userId` | `user_id` | |
| `transactions.orderCode` | `order_code` | |
| `transactions.packageId` | `package_id` | |
| `transactions.cancelledAt` | `cancelled_at` | |
| `outfit_feedback` doc id `{uid}_{outfitId}` | bảng `outfit_feedback`, `unique(user_id, outfit_id)` | Không cần tự ghép id nữa |
| `users/{uid}/styleHistory/{month}` | bảng `style_history`, PK `(user_id, month)` | |
| `havy_quota/{uid}/daily/{dateKey}` | bảng `havy_quota`, PK `(user_id, date_key)` | |
| `rate_limits/{docId}` | bảng `rate_limits`, `id` = docId cũ | |
| `generation_locks/{docId}` | bảng `generation_locks`, `id` = docId cũ | |
| `pending_uploads/{publicId}` | bảng `pending_uploads`, `id` = publicId cũ | |
| `processed_webhooks/{id}` | bảng `processed_webhooks`, `id` = event id | |
| `outfit_generation_jobs/{jobId}` | bảng `outfit_generation_jobs`, `id` = uuid | `jobId` ở client là uuid string, giữ nguyên khi gọi API |
| Firestore `Timestamp` | ISO string / `Date` | `new Date(x).toISOString()` |
| Firestore `serverTimestamp()` | `now()` mặc định ở DB, hoặc `new Date().toISOString()` ở client | Không cần gọi tay khi insert (DB tự điền) |
| Firestore `increment(1)` | đọc rồi +1, hoặc RPC `increment` | Xem outfitService.supabase.js |
| Firestore `deleteField()` | `null` (Supabase update set null) | |
