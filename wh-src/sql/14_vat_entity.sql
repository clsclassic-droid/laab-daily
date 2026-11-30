-- 30 พ.ย. 2569 บอสหนึ่ง "แก้เลย" 18:51: ใบกำกับภาษีในนามร้าน (vat_entity)
--   ปัญหา: บิลเข้าคลังกลาง → VAT ตามไปกับร้านที่เบิก แต่ใบกำกับออกในนามร้านก๋วยเตี๋ยว (ร้านอื่นเคลมไม่ได้)
--   หลัก: มี vat_entity → ลง VAT ซื้อทั้งใบให้ร้านนั้นทันทีวันที่ซื้อ (Dr VAT ซื้อ / Cr ทุนเจ้าของ ของร้านนั้น)
--         ของเข้าคลัง/ร้านด้วยทุนไม่รวม VAT → ร้านไหนเบิกก็ไม่มี VAT ตามไป (unit_vat = 0 ส่วนนี้)
--   ไม่มี vat_entity = แบบเดิมทุกอย่าง
alter table public.inv_purchases add column if not exists vat_entity text check (vat_entity in ('NS','FT','GBS','GBK'));
alter table public.inv_bills add column if not exists vat_entity text check (vat_entity in ('NS','FT','GBS','GBK'));
comment on column public.inv_purchases.vat_entity is 'ใบกำกับภาษีในนามกิจการ (VAT ซื้อลงร้านนี้ทันที ของเข้าคลังทุนไม่รวม VAT)';

create or replace function public.wh_main_bal(p_item uuid, p_skip uuid default null)
returns table(qty numeric, val numeric, vat numeric) language sql stable set search_path = public as $$
  with ev as (
    select p.qty q, p.amount - p.vat_amount v, case when p.vat_entity is null then p.vat_amount else 0 end t
      from inv_purchases p where p.for_loc = 'main' and p.item_id = p_item
    union all select m.qty, m.qty*coalesce(m.unit_cost,0), m.qty*coalesce(m.unit_vat,0) from inv_moves m
      where m.to_loc = 'main' and m.item_id = p_item and m.id is distinct from p_skip
    union all select -m.qty, -m.qty*coalesce(m.unit_cost,0), -m.qty*coalesce(m.unit_vat,0) from inv_moves m
      where m.from_loc = 'main' and m.item_id = p_item and m.id is distinct from p_skip)
  select coalesce(sum(q),0), coalesce(sum(v),0), coalesce(sum(t),0) from ev
$$;

create or replace function public.wh_post_purchase(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare p record; it record; e text; ea record; pa record; va record; net numeric; vline numeric; own_vat boolean; acc text; cr_acc text; no6 text; dsc text;
begin
  delete from journal_entries where source_id = p_id and source_type in ('wh_purchase','wh_pay');
  select * into p from inv_purchases where id = p_id;
  if not found or p.amount = 0 then return; end if;
  select * into it from inv_items where id = p.item_id;
  select entity into e from inv_locations where code = p.for_loc;      -- คลังกลาง/บ้าน = null
  select * into ea from inv_entity_accounts where entity = e;
  select * into pa from inv_entity_accounts where entity = p.paid_entity;
  select * into va from inv_entity_accounts where entity = p.vat_entity;
  own_vat := p.vat_entity is null or p.vat_entity is not distinct from e;   -- VAT เป็นของร้านที่ได้ของเอง (e = null ต้องไม่ทำให้เป็น null)
  no6 := to_char(p.purchase_date,'YYMMDD') || '-' || upper(left(replace(p_id::text,'-',''),8));
  dsc := 'ซื้อ ' || it.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(it.unit,'') || coalesce(' (' || nullif(p.vendor_name,'') || ')','');
  if ea.entity is not null then
    -- VAT: ร้านนี้เคลมได้ = ลงบัญชี VAT ซื้อ · ไม่มีบัญชี VAT (LS) = รวมในต้นทุน · ใบกำกับในนามร้านอื่น = ร้านอื่นเคลม ต้นทุนไม่รวม VAT
    vline := case when own_vat and ea.vat_input_account is not null then p.vat_amount else 0 end;
    net := p.amount - case when own_vat and ea.vat_input_account is null then 0 else p.vat_amount end;
    acc := wh_cost_acc(p.item_id, e);
    cr_acc := case when p.paid_from <> 'pool' and p.paid_entity = e
                   then case when p.paid_from = 'transfer' then coalesce(ea.bank_account, ea.equity_account) else ea.cash_account end
                   else ea.equity_account end;
    perform wh_je(e, p.purchase_date, 'WP-' || no6, dsc, 'wh_purchase', p_id, jsonb_build_array(
      jsonb_build_object('a',acc,'dr',net,'cr',0,'m',it.name),
      jsonb_build_object('a',ea.vat_input_account,'dr',vline,'cr',0,'m','VAT ซื้อ'),
      -- ร้านนี้จ่ายเงินเองแต่ VAT เป็นของร้านในใบกำกับ = ส่วน VAT ถือเป็นถอนทุน
      jsonb_build_object('a',ea.equity_account,'dr',case when not own_vat and cr_acc <> ea.equity_account then p.vat_amount else 0 end,'cr',0,'m','VAT ใบกำกับในนามร้านอื่น'),
      jsonb_build_object('a',cr_acc,'dr',0,'cr',net + vline + case when not own_vat and cr_acc <> ea.equity_account then p.vat_amount else 0 end,'m',null)));
  end if;
  -- ใบกำกับในนามร้านอื่น (หรือของเข้าคลังกลาง): ลง VAT ซื้อทั้งใบให้ร้านในใบกำกับ
  if not own_vat and va.entity is not null and va.vat_input_account is not null and p.vat_amount > 0 then
    perform wh_je(va.entity, p.purchase_date, 'WV-' || no6, 'VAT ซื้อ (ใบกำกับในนามร้าน): ' || dsc, 'wh_purchase', p_id, jsonb_build_array(
      jsonb_build_object('a',va.vat_input_account,'dr',p.vat_amount,'cr',0,'m','VAT ซื้อ'),
      jsonb_build_object('a',va.equity_account,'dr',0,'cr',p.vat_amount,'m',null)));
  end if;
  if p.paid_from <> 'pool' and pa.entity is not null and pa.entity is distinct from ea.entity then
    perform wh_je(pa.entity, p.purchase_date, 'WQ-' || no6, 'จ่ายแทน: ' || dsc, 'wh_pay', p_id, jsonb_build_array(
      jsonb_build_object('a',pa.equity_account,'dr',p.amount,'cr',0,'m',null),
      jsonb_build_object('a',case when p.paid_from = 'transfer' then coalesce(pa.bank_account, pa.cash_account) else pa.cash_account end,
                         'dr',0,'cr',p.amount,'m',null)));
  end if;
end $$;

create or replace function public.wh_vat_in(p_ent text, p_from date, p_to date) returns numeric
language sql stable set search_path = public as $$
  select round(coalesce((select sum(p.vat_amount) from inv_purchases p left join inv_locations l on l.code = p.for_loc
                          where coalesce(p.vat_entity, l.entity) = p_ent and p.purchase_date between p_from and p_to), 0)
             + coalesce((select sum(case when m.from_loc = 'main' then 1 else -1 end * m.qty * coalesce(m.unit_vat,0))
                          from inv_moves m join inv_locations l on l.code = case when m.from_loc = 'main' then m.to_loc else m.from_loc end
                          where l.entity = p_ent and m.move_date between p_from and p_to
                            and (m.from_loc = 'main' or m.to_loc = 'main') and m.from_loc is not null and m.to_loc is not null), 0), 2)
$$;
grant execute on function public.wh_vat_in(text,date,date) to authenticated;
revoke execute on function public.wh_post_purchase(uuid) from public, anon, authenticated;
