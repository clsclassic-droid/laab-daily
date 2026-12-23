-- 66: แยกค่าน้ำแข็งของก๋วยเตี๋ยว/โรงลูกชิ้น ออกจากค่าใช้จ่ายเบ็ดเตล็ด → 5070-NS (มีอยู่แล้ว) · 5070-FT (ใหม่)
insert into accounts (code, entity, name, account_type, normal_balance, is_active, cost_group, notes)
select '5070-FT','FT','ต้นทุนน้ำแข็ง - โรงลูกชิ้น','expense','debit',true,(select cost_group from accounts where code='5020-FT'),'แยกจากค่าใช้จ่ายเบ็ดเตล็ด (23 ธ.ค. 2569)'
where not exists (select 1 from accounts where code='5070-FT');
insert into inv_category_accounts (category, entity, account_code)
select 'ค่าน้ำแข็ง', e, '5070-'||e from (values ('NS'),('FT')) v(e)
where not exists (select 1 from inv_category_accounts c where c.category='ค่าน้ำแข็ง' and c.entity=v.e);
-- ลงบัญชีรายการเก่าใหม่ตามผัง (17 รายการ 4,797.93)
select wh_post_move(m.id) from inv_moves m join inv_items i on i.id=m.item_id
 where i.category='ค่าน้ำแข็ง' and m.from_loc='main' and m.to_loc in ('ns','factory');
