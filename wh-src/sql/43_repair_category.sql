-- 18 ธ.ค. 2569 (บอสหนึ่ง เลือก 2 "แก้เลย" 14:03) — หมวดใหม่ "ค่าซ่อมแซม" ที่หน้ารายจ่ายคลังกลาง
-- ที่มา: ค่าซ่อมรถร้านลาบ ไม่มีหมวดตรง · ผูกบัญชี 6410 ซ่อมแซม/บำรุงรักษาของแต่ละกิจการ (ซัน/เกด ยังไม่มี → สร้าง)
-- หมวดค่าบริการ (is_service): ไม่ใช่ของ ไม่เพิ่มเป็นสินค้าขายซัน/เกด · สินค้าแรก "ค่าซ่อมรถ" คชจ.ของ ร้านลาบ ใช้เงินกองกลาง (แก้ต่อแถวได้)

insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, notes, cost_group)
select '6410-' || e.ent, e.ent, 'ค่าซ่อมแซมและบำรุงรักษา - ' || e.nm, 'expense', 'debit', true, 'หน้ารายจ่าย หมวดค่าซ่อมแซม (18 ธ.ค. 2569)', 'waste_misc'
from (values ('GBS','ลูกชิ้นปิ้งซัน'), ('GBK','ลูกชิ้นปิ้งเกด')) e(ent, nm)
on conflict (code) do nothing;

insert into public.inv_categories(name, sort_order, is_active, group_id, is_service)
select 'ค่าซ่อมแซม', 45, true, g.id, true from public.inv_cat_groups g where g.name = 'บรรจุภัณฑ์ ของใช้ แก๊ส'
on conflict (name) do update set is_active = true, is_service = true, group_id = excluded.group_id, sort_order = excluded.sort_order;

insert into public.inv_category_accounts(category, entity, account_code) values
  ('ค่าซ่อมแซม','LS','6410-LS'), ('ค่าซ่อมแซม','NS','6410-NS'), ('ค่าซ่อมแซม','FT','6410-FT'),
  ('ค่าซ่อมแซม','GBS','6410-GBS'), ('ค่าซ่อมแซม','GBK','6410-GBK')
on conflict (category, entity) do update set account_code = excluded.account_code;

insert into public.inv_items(name, unit, category, tier, def_for_loc, def_paid_from, sort_order)
select 'ค่าซ่อมรถ', 'ครั้ง', 'ค่าซ่อมแซม', 1, 'ls', 'pool', 1
where not exists (select 1 from public.inv_items i where i.name = 'ค่าซ่อมรถ');
