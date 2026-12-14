-- 14 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 13:43)
-- 1) ค่าเก็บขยะ (เทศบาลเก็บรายวัน ทุกร้าน) → หมวดใหม่ "ค่าเก็บขยะ" ที่หน้าซื้อของ · ร้านละแถว · ค่าปกติ ใช้เงินกองกลางจ่าย
--    หมวดค่าบริการ (is_service) = ไม่ใช่ของ: ไม่เข้าสต๊อก ไม่เพิ่มเป็นสินค้าขายของซัน/เกดเอง
-- 2) คชจ.คงที่: หัวข้อ "ภาษี / ค่าธรรมเนียม" — บัญชีใหม่ ภาษีป้าย · ภาษีที่ดินฯ · ค่าต่อใบอนุญาต · ค่าประกันสังคม · ค่าปรับ
--    6370 กลับเป็น "ภาษีสรรพสามิต" อย่างเดียว (ใบอนุญาตแยกไป 6373)
-- ไม่แก้ข้อมูลเดิม (ยังไม่มีรายการในบัญชี 6370 ที่เป็นค่าใบอนุญาต — ตรวจ 14 ธ.ค.)

-- ── บัญชี ──
with e(ent, nm) as (values ('LS','ร้านลาบ'), ('NS','ร้านก๋วยเตี๋ยว'), ('FT','โรงลูกชิ้น'), ('GBS','ลูกชิ้นปิ้งซัน'), ('GBK','ลูกชิ้นปิ้งเกด')),
     a(base, label, note) as (values
       ('6150', 'ค่าเก็บขยะ', 'หน้าซื้อของ หมวดค่าเก็บขยะ (14 ธ.ค. 2569)'),
       ('6371', 'ภาษีป้าย', 'คชจ.คงที่ (14 ธ.ค. 2569)'),
       ('6372', 'ภาษีที่ดินและสิ่งปลูกสร้าง', 'คชจ.คงที่ (14 ธ.ค. 2569)'),
       ('6373', 'ค่าต่อใบอนุญาต (อย. ฯลฯ)', 'คชจ.คงที่ (14 ธ.ค. 2569)'),
       ('6374', 'ค่าประกันสังคม', 'คชจ.คงที่ (14 ธ.ค. 2569)'),
       ('6390', 'ค่าปรับ', 'คชจ.คงที่ (14 ธ.ค. 2569) — แยกไว้ให้สำนักงานบัญชีดู (อาจหักเป็นรายจ่ายทางภาษีไม่ได้)'))
insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, notes, cost_group)
select a.base || '-' || e.ent, e.ent, a.label || ' - ' || e.nm, 'expense', 'debit', true, a.note, 'waste_misc' from a cross join e
on conflict (code) do nothing;

update public.accounts set name = replace(name, 'ภาษีสรรพสามิต/ใบอนุญาต', 'ภาษีสรรพสามิต') where code like '6370-%';

-- ── หมวดค่าบริการ ──
alter table public.inv_categories add column if not exists is_service boolean not null default false;
comment on column public.inv_categories.is_service is 'หมวดค่าบริการ (เช่น ค่าเก็บขยะ) — ไม่ใช่ของ: ไม่เพิ่มเป็นสินค้าขายซัน/เกดเอง (14 ธ.ค. 2569)';

insert into public.inv_categories(name, sort_order, is_active, group_id, is_service)
select 'ค่าเก็บขยะ', 50, true, g.id, true from public.inv_cat_groups g where g.name = 'บรรจุภัณฑ์ ของใช้ แก๊ส'
on conflict (name) do update set is_active = true, is_service = true, group_id = excluded.group_id, sort_order = excluded.sort_order;

insert into public.inv_category_accounts(category, entity, account_code) values
  ('ค่าเก็บขยะ','LS','6150-LS'), ('ค่าเก็บขยะ','NS','6150-NS'), ('ค่าเก็บขยะ','FT','6150-FT'),
  ('ค่าเก็บขยะ','GBS','6150-GBS'), ('ค่าเก็บขยะ','GBK','6150-GBK')
on conflict (category, entity) do update set account_code = excluded.account_code;

-- ร้านละแถว · คชจ.ของ = ร้านนั้น · ใช้เงินกองกลางจ่าย (บอสหนึ่ง 13:42)
insert into public.inv_items(name, unit, category, tier, def_for_loc, def_paid_from, sort_order)
select v.nm, 'วัน', 'ค่าเก็บขยะ', 1, v.loc, 'pool', v.so from (values
  ('ค่าเก็บขยะ ร้านลาบ', 'ls', 1), ('ค่าเก็บขยะ ร้านก๋วยเตี๋ยว', 'ns', 2), ('ค่าเก็บขยะ โรงลูกชิ้น', 'factory', 3),
  ('ค่าเก็บขยะ ซัน', 'gbs', 4), ('ค่าเก็บขยะ เกด', 'gbk', 5)) v(nm, loc, so)
where not exists (select 1 from public.inv_items i where i.name = v.nm);

-- ซื้อเข้าซัน/เกด: ของในหมวดค่าบริการไม่ต้องเป็นสินค้าขาย
create or replace function public.gb_ensure_sale_item(p_item uuid, p_loc text)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_ent text; v_prod boolean;
begin
  v_ent := case p_loc when 'gbs' then 'GBS' when 'gbk' then 'GBK' else null end;
  if v_ent is null or p_item is null then return; end if;
  select is_produced into v_prod from inv_items where id = p_item;
  if v_prod is null or v_prod then return; end if;   -- ของผลิตเองมีสินค้าขายตั้งไว้แล้ว
  if exists (select 1 from inv_items i join inv_categories c on c.name = i.category where i.id = p_item and c.is_service) then return; end if;   -- ค่าบริการ (14 ธ.ค. 2569)
  insert into inv_sale_items(entity, item_id, price, is_active, sort_order)
    values (v_ent, p_item, null, true, 100)
  on conflict (entity, item_id) do nothing;          -- ราคา null = ยังไม่ตั้ง (หน้าเว็บขึ้นเตือน)
end $function$;
