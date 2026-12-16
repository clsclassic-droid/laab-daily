-- 41) ของใช้ในร้าน ไม่ขึ้นเป็นสินค้าขายซัน/เกด (16 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 17:01)
--   ที่มา: ย้ายแก๊ส (ถัง 7 กก.) ไปซัน/เกด → gb_ensure_sale_item เพิ่มเป็นสินค้าขาย (ราคายังไม่ตั้ง) ขึ้นในตารางนับของ "ขายได้ 1"
--   บอสเลือก: ทุกหมวดในหัวข้อ "บรรจุภัณฑ์ ของใช้ แก๊ส" (ไม่ต้องเพิ่มช่องติ๊กที่สินค้า)
-- · inv_cat_groups.shop_supply = หัวข้อของใช้ในร้าน · ของในหมวดใต้หัวข้อนี้ ย้าย/ซื้อเข้าซัน/เกด = ต้นทุนร้าน (เดิม) แต่ไม่เพิ่มเป็นสินค้าขาย
-- · ลบแก๊สที่เด้งเป็นสินค้าขายซัน/เกด วันนี้ (ราคายังไม่ตั้ง ยังไม่เคยนับ/ขาย)

alter table inv_cat_groups add column if not exists shop_supply boolean not null default false;
update inv_cat_groups set shop_supply = true where name = 'บรรจุภัณฑ์ ของใช้ แก๊ส';

create or replace function public.gb_ensure_sale_item(p_item uuid, p_loc text)
returns void language plpgsql security definer set search_path = public as $$
declare v_ent text; v_prod boolean;
begin
  v_ent := case p_loc when 'gbs' then 'GBS' when 'gbk' then 'GBK' else null end;
  if v_ent is null or p_item is null then return; end if;
  select is_produced into v_prod from inv_items where id = p_item;
  if v_prod is null or v_prod then return; end if;   -- ของผลิตเองมีสินค้าขายตั้งไว้แล้ว
  if exists (select 1 from inv_items i join inv_categories c on c.name = i.category where i.id = p_item and c.is_service) then return; end if;   -- ค่าบริการ (14 ธ.ค. 2569)
  if exists (select 1 from inv_items i join inv_categories c on c.name = i.category join inv_cat_groups g on g.id = c.group_id
             where i.id = p_item and g.shop_supply) then return; end if;   -- ของใช้ในร้าน (16 ธ.ค. 2569)
  insert into inv_sale_items(entity, item_id, price, is_active, sort_order)
    values (v_ent, p_item, null, true, 100)
  on conflict (entity, item_id) do nothing;          -- ราคา null = ยังไม่ตั้ง (หน้าเว็บขึ้นเตือน)
end $$;

delete from inv_sale_items s using inv_items i, inv_categories c, inv_cat_groups g
where s.item_id = i.id and c.name = i.category and g.id = c.group_id and g.shop_supply
  and s.entity in ('GBS', 'GBK') and s.price is null
  and not exists (select 1 from inv_counts k where k.item_id = s.item_id and k.location = lower(s.entity));
