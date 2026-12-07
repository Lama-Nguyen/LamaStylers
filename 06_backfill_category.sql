-- 06_backfill_category.sql — (v3.1.16) Gán lại category cho các món đã lưu
-- thiếu category (lỗi đường tắt "Bỏ qua, tự điền thủ công" bỏ qua bước chọn
-- nhóm → category NULL → món không hiện ở tab Quần/Áo... mà chỉ thấy ở
-- "Tất cả"). Chạy 1 lần trong Supabase SQL Editor, sau đó không cần chạy lại
-- (từ v3.1.16 app chặn lưu khi chưa có nhóm đồ + tự suy nhóm từ loại đồ).
--
-- Thứ tự quan trọng: nhóm cụ thể trước, nhóm chung sau (vd. "Áo khoác" chứa
-- "Áo" nên outerwear phải chạy trước tops; "Váy" chạy trước pants).

-- Mũ/Nón (kể cả tóc giả — vùng xám, AI hay nhận thành Beanie)
update public.clothing_items set category = 'headwear'
where category is null
  and (type ilike '%mũ%' or type ilike '%nón%' or type ilike '%beanie%'
    or type ilike '%tóc giả%' or type ilike '%toc gia%' or type ilike '%wig%'
    or type ilike '%cap%' or type ilike '%beret%' or type ilike '%fedora%'
    or custom_type ilike '%tóc giả%' or custom_type ilike '%wig%');

-- Giày/Dép
update public.clothing_items set category = 'footwear'
where category is null
  and (type ilike '%giày%' or type ilike '%dép%' or type ilike '%sandal%'
    or type ilike '%sneaker%' or type ilike '%boot%' or type ilike '%shoe%');

-- Đầm/Váy
update public.clothing_items set category = 'dresses'
where category is null
  and (type ilike '%đầm%' or type ilike '%váy%' or type ilike '%dress%'
    or type ilike '%skirt%' or type ilike '%áo dài%' or type ilike '%yếm váy%');

-- Áo khoác ngoài (chạy TRƯỚC tops vì "Áo khoác" chứa "Áo")
update public.clothing_items set category = 'outerwear'
where category is null
  and (type ilike '%áo khoác%' or type ilike '%jacket%' or type ilike '%blazer%'
    or type ilike '%bomber%' or type ilike '%trench%' or type ilike '%parka%'
    or type ilike '%puffer%' or type ilike '%coat%' or type ilike '%cardigan%');

-- Quần
update public.clothing_items set category = 'pants'
where category is null
  and (type ilike '%quần%' or type ilike '%cargo%' or type ilike '%jean%'
    or type ilike '%kaki%' or type ilike '%jogger%' or type ilike '%legging%'
    or type ilike '%short%' or type ilike '%pant%' or type ilike '%culotte%'
    or custom_type ilike '%quần%');

-- Phụ kiện
update public.clothing_items set category = 'accessories'
where category is null
  and (type ilike '%túi%' or type ilike '%kính%' or type ilike '%đồng hồ%'
    or type ilike '%thắt lưng%' or type ilike '%khăn%' or type ilike '%dây chuyền%'
    or type ilike '%vòng%' or type ilike '%nhẫn%' or type ilike '%balo%'
    or type ilike '%ví%' or type ilike '%găng tay%' or type ilike '%tất%');

-- Áo (nhóm chung, chạy cuối cùng)
update public.clothing_items set category = 'tops'
where category is null
  and (type ilike '%áo%' or type ilike '%hoodie%' or type ilike '%t-shirt%'
    or type ilike '%sweater%' or type ilike '%polo%' or type ilike '%sơ mi%'
    or type ilike '%tank%' or type ilike '%croptop%' or type ilike '%len%');

-- Kiểm tra kết quả: số món vẫn thiếu category sau khi chạy (nên về 0 nếu
-- loại đồ nhận diện được; món nào còn NULL thì user sửa tay trong app).
select category, count(*) as so_mon
from public.clothing_items
group by category
order by category;
