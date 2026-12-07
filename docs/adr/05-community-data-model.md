# ADR-05 — Mô hình dữ liệu cộng đồng (hub)

Ngày: 29/11/2026.

## Bảng (Supabase, xem 05_community.sql)

- `community_posts`: id, user_id, outfit_id, title, tags, status
  ('pending'|'approved'|'rejected'|'hidden'), likes_count, saves_count,
  comments_count, has_affiliate_links (luôn true khi bài có món gắn link), created_at.
- `community_post_items`: post_id, keyword, category, affiliate_market (shopee|lazada|null).
  Chỉ lưu keyword, KHÔNG cho dán link tự do; link Mua dựng ở server từ env template qua /api/go.
- `community_likes`, `community_saves`: (post_id, user_id) duy nhất.
- `community_reports`: post_id, user_id, reason. Đủ 3 reports → post chuyển status='hidden' chờ admin.
- `community_comments`: post_id, user_id, content (giới hạn độ dài, kiểm duyệt từ khóa).

## Quy tắc

- Ai cũng đọc được bài status='approved'. Chỉ chủ bài sửa/xóa.
- Số đếm chỉ server cập nhật (transaction), client không tự ghi.
- Bài mới kiểm duyệt tự động (chặn từ khóa tục/rác, title rỗng/quá dài) rồi mới hiện;
  mặc định công khai sau kiểm duyệt tự động.
- Ghi chú "Bài có liên kết tiếp thị" luôn kèm theo bài, không được tắt.
- Ảnh đăng lên đã xóa EXIF ở client trước khi upload; không cho đăng ảnh có mặt người nếu chưa được chọn.
- Feed 3 lọc: Mới nhất / Nổi bật / Đã lưu. Phân trang bằng cursor created_at.
- Tab Cộng đồng thay tab Yêu thích ở bottom nav; Yêu thích gộp vào Cộng đồng (lọc Đã lưu).
