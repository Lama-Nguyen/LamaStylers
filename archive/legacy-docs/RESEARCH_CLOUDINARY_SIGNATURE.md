# Ghi chú tài liệu Cloudinary

- Official authentication signatures: https://cloudinary.com/documentation/authentication_signatures
  - Signed upload request phải gửi đúng các trường và giá trị đã ký, bao gồm timestamp.
  - Không ký file, cloud_name, resource_type, api_key.
  - Với nhiều trường: sắp xếp theo tên, nối `key=value` bằng `&`, rồi nối API secret trực tiếp (không delimiter), băm SHA-1/SHA-256.
  - Timestamp Unix seconds có hiệu lực một giờ.
- Official Upload API `upload` reference: https://cloudinary.com/documentation/image_upload_api_reference_upload
  - Trang liệt kê tham số upload, trong đó có `folder`, `public_id`, `overwrite`; không tìm thấy `max_bytes` trong phần tham số upload.
  - `folder` deprecated với dynamic folder mode; `asset_folder`/`public_id_prefix` có điều kiện theo mode. Chưa xác định dynamic folder là nguyên nhân hiện tại.
- Quan sát lỗi người dùng: Cloudinary trả `Invalid Signature` và “String to sign” bắt đầu `folder=avatars&overwrite=true&public_id...`, không có `max_bytes` trong phần đã ghi lại. Mã cũ backend/client lại ký và gửi `max_bytes`; bằng chứng khớp cho thấy tham số không hợp lệ/không được Cloudinary đưa vào string ký gây mismatch. Patch hiện tại bỏ field khỏi chữ ký/request nhưng giữ giới hạn UX phía client.
