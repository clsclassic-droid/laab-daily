-- 18 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 17:34) — หมวดใหม่ "ค่าข้าวพนักงาน" ที่หน้ารายจ่ายคลังกลาง (ต่อจาก "อุปกรณ์ ตะแกรง ไม้กวาด")
-- ร้านลาบ / ร้านก๋วยเตี๋ยว / โรงลูกชิ้น มีค่าข้าว → 6020 ของแต่ละร้าน · กองกลางจ่ายเป็นค่าตั้งต้น · ยอดไม่แน่นอน กรอกเองทุกครั้ง (ไม่ตั้งราคา)
-- โรงลูกชิ้นเอาก๋วยเตี๋ยว/อาหารจากร้านก๋วยเตี๋ยวหรือร้านลาบไม่จ่าย → จ่ายจาก "เอาจากร้านอื่น" (หนี้ระหว่างร้าน) คิดราคาขายในเมนู
--   ฝั่งร้านที่ให้: หักต้นทุนอาหารของร้าน → บัญชีใหม่ 5095 (ไม่ใช่ 6020 ของร้านนั้น ซึ่งเป็นค่าข้าวพนักงานของร้านเอง)

insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, notes, cost_group)
select '5095-' || e.ent, e.ent, 'อาหารที่ให้ร้านในเครือ (หักต้นทุนอาหาร) - ' || e.nm, 'expense', 'debit', true,
       'ฝั่งร้านที่ให้อาหาร/ก๋วยเตี๋ยวแก่ร้านในเครือ (ค้างรับ) ยอดเป็นลบ = ลดต้นทุน (18 ธ.ค. 2569)', 'food'
from (values ('LS','ร้านลาบ'), ('NS','ร้านก๋วยเตี๋ยว')) e(ent, nm)
on conflict (code) do nothing;

alter table public.inv_category_accounts add column if not exists ic_give_account text references public.accounts(code);
comment on column public.inv_category_accounts.ic_give_account is
  'บัญชีฝั่งร้านที่ให้ของ (เอาจากร้านอื่น) ถ้าไม่ใช้บัญชีเดียวกับหมวด — null = ใช้ wh_cost_acc เดิม';

insert into public.inv_categories(name, sort_order, is_active, group_id, is_service)
select 'ค่าข้าวพนักงาน', 42, true, g.id, true from public.inv_cat_groups g where g.name = 'บรรจุภัณฑ์ ของใช้ แก๊ส'
on conflict (name) do update set is_active = true, is_service = true, group_id = excluded.group_id, sort_order = excluded.sort_order;

insert into public.inv_category_accounts(category, entity, account_code, ic_give_account) values
  ('ค่าข้าวพนักงาน','LS','6020-LS','5095-LS'), ('ค่าข้าวพนักงาน','NS','6020-NS','5095-NS'), ('ค่าข้าวพนักงาน','FT','6020-FT',null)
on conflict (category, entity) do update set account_code = excluded.account_code, ic_give_account = excluded.ic_give_account;

insert into public.inv_items(name, unit, category, tier, def_for_loc, def_paid_from, sort_order)
select 'ค่าข้าวพนักงาน', 'ครั้ง', 'ค่าข้าวพนักงาน', 1, 'ls', 'pool', 1
where not exists (select 1 from public.inv_items i where i.name = 'ค่าข้าวพนักงาน' and i.category = 'ค่าข้าวพนักงาน');

-- ฝั่งร้านที่ให้ของ: ใช้ ic_give_account ถ้าหมวดตั้งไว้ (เดิม = wh_cost_acc เสมอ)
create or replace function public.wh_ic_give_acc(p_item uuid, p_ent text) returns text
language sql stable set search_path = public as $$
  select coalesce((select ca.ic_give_account from inv_category_accounts ca join inv_items i on i.category = ca.category
                   where i.id = p_item and ca.entity = p_ent), wh_cost_acc(p_item, p_ent))
$$;

-- แก้ wh_post_purchase บรรทัดเดียว (ฝั่งร้านที่ให้ของ) ด้วยการแทนข้อความในนิยามปัจจุบัน — ส่วนอื่นเหมือนเดิมทุกตัวอักษร
do $do$
declare d text; a text := $a$jsonb_build_object('a',wh_cost_acc(p.item_id,p.paid_entity),'dr',0,'cr',p.amount,'m',it.name)$a$;
begin
  d := pg_get_functiondef('public.wh_post_purchase'::regproc);
  if position(a in d) = 0 then raise exception 'ไม่เจอบรรทัดฝั่งร้านที่ให้ของใน wh_post_purchase'; end if;
  execute replace(d, a, $b$jsonb_build_object('a',wh_ic_give_acc(p.item_id,p.paid_entity),'dr',0,'cr',p.amount,'m',it.name)$b$);
end $do$;
