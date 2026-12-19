-- DB 48 (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:33): หน้ารายจ่ายคลังกลาง "โอน" เลือกบัญชีได้
--  · โอน/ลิ้นชัก จากร้านอื่น (paid_entity ≠ ร้านตาม คชจ.ของ) → ตั้งหนี้ระหว่างร้านทุกคู่ (บอส "ตั้งหนี้ทุกคู่")
--      ร้านที่ใช้: Dr ต้นทุน / Cr เจ้าหนี้ระหว่างกิจการ (inv_ic_accounts.pay_account)
--      ร้านที่จ่าย: Dr ลูกหนี้ระหว่างกิจการ (recv_account) / Cr ธนาคาร(โอน) หรือ เงินสด(ลิ้นชัก)   ใบ WQ- source wh_pay (การ์ดยอดโอนเห็นเหมือนเดิม)
--    คชจ.ของ คลังกลาง/บ้าน (ไม่มีกิจการ) → แบบเดิม: ร้านที่จ่าย Dr ทุน Cr ธนาคาร
--  · โอนจากบัญชีส่วนตัว = paid_from 'transfer' + paid_entity null → Cr ทุนของร้าน (เหมือนกองกลาง) ไม่หักบัญชีร้านไหน
alter table inv_purchases drop constraint inv_purchases_check;
alter table inv_purchases add constraint inv_purchases_check check (
  ((paid_from = any (array['pool','credit'])) and paid_entity is null)
  or (paid_from = 'drawer' and paid_entity is not null)
  or (paid_from = 'transfer')
  or ((paid_from = 'ic') and (not has_tax_invoice) and (bill_id is null) and (paid_entity is not null)
      and (paid_entity = any (array['LS','NS','FT','GBK','GBS'])) and (for_loc = any (array['ls','ns','factory','gbs','gbk']))
      and (paid_entity <> case for_loc when 'ls' then 'LS' when 'ns' then 'NS' when 'factory' then 'FT' when 'gbs' then 'GBS' when 'gbk' then 'GBK' else null end)));

CREATE OR REPLACE FUNCTION public.wh_post_purchase(p_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare p record; it record; e text; ea record; pa record; va record; net numeric; vline numeric; own_vat boolean; acc text; cr_acc text; no6 text; dsc text; ic boolean; xp boolean;
  ica inv_ic_accounts%rowtype; icg inv_ic_accounts%rowtype;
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
  -- จ่ายจากเงินร้านอื่น (โอน/ลิ้นชัก) → หนี้ระหว่างร้าน (DB 48)
  xp := p.paid_from in ('drawer','transfer') and p.paid_entity is not null and ea.entity is not null and pa.entity is not null and p.paid_entity <> e;
  if ic or xp then
    select * into ica from inv_ic_accounts where entity = e and counterparty = p.paid_entity;
    select * into icg from inv_ic_accounts where entity = p.paid_entity and counterparty = e;
    if ica.entity is null or icg.entity is null then raise exception 'ไม่มีบัญชีหนี้ระหว่างร้าน % ↔ %', e, p.paid_entity; end if;
  end if;
  own_vat := p.vat_entity is null or p.vat_entity is not distinct from e;
  no6 := to_char(p.purchase_date,'YYMMDD') || '-' || upper(left(replace(p_id::text,'-',''),8));
  dsc := case when ic then 'เอาจาก' || ic_ent_name(p.paid_entity) || ' (ค้างจ่าย): ' else 'ซื้อ ' end || it.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(it.unit,'')
         || case when ic then '' else coalesce(' (' || nullif(p.vendor_name,'') || ')','') end;
  if ea.entity is not null then
    vline := case when own_vat and ea.vat_input_account is not null then p.vat_amount else 0 end;
    net := p.amount - case when own_vat and ea.vat_input_account is null then 0 else p.vat_amount end;
    acc := wh_cost_acc(p.item_id, e);
    cr_acc := case when ic or xp then ica.pay_account
                   when p.paid_from in ('drawer','transfer') and p.paid_entity = e
                   then case when p.paid_from = 'transfer' then coalesce(ea.bank_account, ea.equity_account) else ea.cash_account end
                   else ea.equity_account end;
    perform wh_je(e, p.purchase_date, 'WP-' || no6,
      case when xp then 'ซื้อ (' || ic_ent_name(p.paid_entity) || case when p.paid_from = 'transfer' then 'โอนจ่าย' else 'จ่ายเงินสด' end || ' ค้างจ่าย): ' || substr(dsc, 6) else dsc end,
      'wh_purchase', p_id, jsonb_build_array(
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
  if ic then
    perform wh_je(p.paid_entity, p.purchase_date, 'WI-' || no6,
      ic_ent_name(e) || 'เอาไป (ค้างรับ): ' || it.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(it.unit,''),
      'wh_purchase', p_id, jsonb_build_array(
      jsonb_build_object('a',icg.recv_account,'dr',p.amount,'cr',0,'m',null),
      jsonb_build_object('a',wh_ic_give_acc(p.item_id,p.paid_entity),'dr',0,'cr',p.amount,'m',it.name)));
  elsif p.paid_from in ('drawer','transfer') and pa.entity is not null and pa.entity is distinct from ea.entity then
    perform wh_je(pa.entity, p.purchase_date, 'WQ-' || no6,
      case when xp then 'จ่ายแทน' || ic_ent_name(e) || ' (ค้างรับ): ' else 'จ่ายแทน: ' end || dsc, 'wh_pay', p_id, jsonb_build_array(
      jsonb_build_object('a',case when xp then icg.recv_account else pa.equity_account end,'dr',p.amount,'cr',0,'m',null),
      jsonb_build_object('a',case when p.paid_from = 'transfer' then coalesce(pa.bank_account, pa.cash_account) else pa.cash_account end,
                         'dr',0,'cr',p.amount,'m',null)));
  end if;
end $function$;
