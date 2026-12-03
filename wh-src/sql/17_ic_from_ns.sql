-- 3 ธ.ค. 2569 migration wh_18_ic_from_ns — ร้านลาบเอาของจากร้านก๋วยเตี๋ยว (คนละผู้เสียภาษี) = ตั้งหนี้ระหว่างกิจการ
-- paid_from 'ic' (คชจ.ของ ต้องเป็น ls, paid_entity = NS, ไม่มีใบกำกับ)
--   LS: Dr ต้นทุนตามหมวด / Cr 2100-LS เจ้าหนี้ระหว่างกิจการ (ร้านก๋วยเตี๋ยว)
--   NS: Dr 1140-NS ลูกหนี้ระหว่างกิจการ (ร้านลาบ) / Cr ต้นทุนตามหมวดของ NS (ลดต้นทุน — ยังไม่คิด VAT ขาย รอนักบัญชี)
insert into accounts(code, entity, name, account_type, normal_balance, is_active, notes)
values ('1140-NS','NS','ลูกหนี้ระหว่างกิจการ (ร้านลาบ)','asset','debit',true,'ค่าของที่ร้านลาบเอาไปจากร้านก๋วยเตี๋ยว (คู่กับ 2100-LS)')
on conflict (code) do nothing;

alter table inv_purchases drop constraint inv_purchases_paid_from_check;
alter table inv_purchases add constraint inv_purchases_paid_from_check check (paid_from = any (array['pool','drawer','transfer','credit','ic']));
alter table inv_purchases drop constraint inv_purchases_check;
alter table inv_purchases add constraint inv_purchases_check check (
  (paid_from in ('pool','credit') and paid_entity is null)
  or (paid_from in ('drawer','transfer') and paid_entity is not null)
  or (paid_from = 'ic' and paid_entity = 'NS' and for_loc = 'ls' and not has_tax_invoice));
alter table inv_items drop constraint inv_items_def_paid_from_check;
alter table inv_items add constraint inv_items_def_paid_from_check check (def_paid_from = any (array['pool','drawer','transfer','credit','ic']));

create or replace function public.wh_post_purchase(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare p record; it record; e text; ea record; pa record; va record; net numeric; vline numeric; own_vat boolean; acc text; cr_acc text; no6 text; dsc text; ic boolean;
begin
  delete from journal_entries where source_id = p_id and source_type in ('wh_purchase','wh_pay');
  select * into p from inv_purchases where id = p_id;
  if not found or p.amount = 0 then return; end if;
  select * into it from inv_items where id = p.item_id;
  select entity into e from inv_locations where code = p.for_loc;
  select * into ea from inv_entity_accounts where entity = e;
  select * into pa from inv_entity_accounts where entity = p.paid_entity;
  select * into va from inv_entity_accounts where entity = p.vat_entity;
  ic := p.paid_from = 'ic';
  own_vat := p.vat_entity is null or p.vat_entity is not distinct from e;
  no6 := to_char(p.purchase_date,'YYMMDD') || '-' || upper(left(replace(p_id::text,'-',''),8));
  dsc := case when ic then 'ค้างร้านก๋วยเตี๋ยว: ' else 'ซื้อ ' end || it.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(it.unit,'')
         || case when ic then '' else coalesce(' (' || nullif(p.vendor_name,'') || ')','') end;
  if ea.entity is not null then
    vline := case when own_vat and ea.vat_input_account is not null then p.vat_amount else 0 end;
    net := p.amount - case when own_vat and ea.vat_input_account is null then 0 else p.vat_amount end;
    acc := wh_cost_acc(p.item_id, e);
    cr_acc := case when ic then '2100-' || e
                   when p.paid_from in ('drawer','transfer') and p.paid_entity = e
                   then case when p.paid_from = 'transfer' then coalesce(ea.bank_account, ea.equity_account) else ea.cash_account end
                   else ea.equity_account end;
    perform wh_je(e, p.purchase_date, 'WP-' || no6, dsc, 'wh_purchase', p_id, jsonb_build_array(
      jsonb_build_object('a',acc,'dr',net,'cr',0,'m',it.name),
      jsonb_build_object('a',ea.vat_input_account,'dr',vline,'cr',0,'m','VAT ซื้อ'),
      jsonb_build_object('a',ea.equity_account,'dr',case when not own_vat and cr_acc <> ea.equity_account then p.vat_amount else 0 end,'cr',0,'m','VAT ใบกำกับในนามร้านอื่น'),
      jsonb_build_object('a',cr_acc,'dr',0,'cr',net + vline + case when not own_vat and cr_acc <> ea.equity_account then p.vat_amount else 0 end,'m',null)));
  end if;
  if not own_vat and va.entity is not null and va.vat_input_account is not null and p.vat_amount > 0 then
    perform wh_je(va.entity, p.purchase_date, 'WV-' || no6, 'VAT ซื้อ (ใบกำกับในนามร้าน): ' || dsc, 'wh_purchase', p_id, jsonb_build_array(
      jsonb_build_object('a',va.vat_input_account,'dr',p.vat_amount,'cr',0,'m','VAT ซื้อ'),
      jsonb_build_object('a',va.equity_account,'dr',0,'cr',p.vat_amount,'m',null)));
  end if;
  if ic then   -- ฝั่งร้านก๋วยเตี๋ยว: ลูกหนี้ร้านลาบ / ลดต้นทุนตามหมวด
    perform wh_je('NS', p.purchase_date, 'WI-' || no6, 'ร้านลาบเอาไป (ค้างรับ): ' || it.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(it.unit,''),
      'wh_purchase', p_id, jsonb_build_array(
      jsonb_build_object('a','1140-NS','dr',p.amount,'cr',0,'m',null),
      jsonb_build_object('a',wh_cost_acc(p.item_id,'NS'),'dr',0,'cr',p.amount,'m',it.name)));
  elsif p.paid_from in ('drawer','transfer') and pa.entity is not null and pa.entity is distinct from ea.entity then
    perform wh_je(pa.entity, p.purchase_date, 'WQ-' || no6, 'จ่ายแทน: ' || dsc, 'wh_pay', p_id, jsonb_build_array(
      jsonb_build_object('a',pa.equity_account,'dr',p.amount,'cr',0,'m',null),
      jsonb_build_object('a',case when p.paid_from = 'transfer' then coalesce(pa.bank_account, pa.cash_account) else pa.cash_account end,
                         'dr',0,'cr',p.amount,'m',null)));
  end if;
end $$;
