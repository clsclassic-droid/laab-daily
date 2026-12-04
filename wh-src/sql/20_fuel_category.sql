-- wh_21_fuel_category — แยกค่าน้ำมัน/ค่าขนส่งออกจากค่าแก๊ส (4 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:44)
-- เดิม หมวด "แก็ส ถ่าน น้ำมันรถ ค่าขนส่ง" ลงบัญชี 6140 (ค่าแก๊ส) ทุกร้าน → ค่าน้ำมันปนค่าแก๊สในหน้ารายวัน
-- ใหม่: "แก็ส ถ่าน" → 6140 · "น้ำมันรถ ค่าขนส่ง" → 6510 (ทุกร้าน; เปิด 6510-GBS / 6510-GBK ใหม่)
-- ยังไม่มีรายการค่าน้ำมันที่ลงไว้ → ไม่ต้องลงบัญชีใหม่ย้อนหลัง

insert into accounts(code, entity, name, account_type, normal_balance, cost_group) values
  ('6510-GBS', 'GBS', 'ค่าขนส่ง/ค่าน้ำมัน - ลูกชิ้นปิ้งซัน', 'expense', 'debit', 'transport'),
  ('6510-GBK', 'GBK', 'ค่าขนส่ง/ค่าน้ำมัน - ลูกชิ้นปิ้งเกด', 'expense', 'debit', 'transport')
on conflict (code) do nothing;

-- เปลี่ยนชื่อหมวดเดิม → "แก็ส ถ่าน" (หมวดอ้างด้วยชื่อ ไม่มี FK)
insert into inv_categories(name, sort_order, is_active, group_id)
  select 'แก็ส ถ่าน', sort_order, is_active, group_id from inv_categories where name = 'แก็ส ถ่าน น้ำมันรถ ค่าขนส่ง'
on conflict (name) do nothing;
update inv_items set category = 'แก็ส ถ่าน' where category = 'แก็ส ถ่าน น้ำมันรถ ค่าขนส่ง';
update inv_category_accounts set category = 'แก็ส ถ่าน' where category = 'แก็ส ถ่าน น้ำมันรถ ค่าขนส่ง';
delete from inv_categories where name = 'แก็ส ถ่าน น้ำมันรถ ค่าขนส่ง';

-- หมวดใหม่ ต่อจาก "แก็ส ถ่าน" ในหัวข้อเดียวกัน
insert into inv_categories(name, sort_order, is_active, group_id)
  select 'น้ำมันรถ ค่าขนส่ง', sort_order + 5, true, group_id from inv_categories where name = 'แก็ส ถ่าน'
on conflict (name) do nothing;
insert into inv_category_accounts(category, entity, account_code)
  select 'น้ำมันรถ ค่าขนส่ง', e, '6510-' || e from unnest(array['LS','NS','FT','GBS','GBK']) e
on conflict do nothing;

-- ย้าย ค่าน้ำมันไปตลาด + ค่าขนส่ง(รับของ) (มีอยู่แล้ว ใช้แทนการเพิ่ม "ค่าขนส่ง" ใหม่ กันชื่อซ้ำ) · เพิ่ม ค่าน้ำมันรถ
update inv_items set category = 'น้ำมันรถ ค่าขนส่ง' where name in ('ค่าน้ำมันไปตลาด', 'ค่าขนส่ง(รับของ)');
insert into inv_items(name, unit, tier, category, sort_order)
  select 'ค่าน้ำมันรถ', 'ครั้ง', 2, 'น้ำมันรถ ค่าขนส่ง', 110
  where not exists (select 1 from inv_items i where i.name = 'ค่าน้ำมันรถ');
-- ลงบัญชีรายการเดิมของสองรายการนี้ใหม่ (ถ้าเป็นของร้าน จะย้ายจาก 6140 ไป 6510)
select wh_post_purchase(p.id) from inv_purchases p join inv_items i on i.id = p.item_id
  where i.name in ('ค่าน้ำมันไปตลาด', 'ค่าขนส่ง(รับของ)');
