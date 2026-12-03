-- 3 ธ.ค. 2569 migration wh_19_ic_all — เอาของข้ามร้านได้ทุกคู่ (คิดราคาทุน) + จ่ายคืนหนี้ระหว่างร้าน
-- ต่อจาก 17_ic_from_ns.sql (เดิมรองรับแค่ ร้านลาบเอาจากร้านก๋วยเตี๋ยว)
--   inv_purchases paid_from 'ic' : paid_entity = ร้านที่ให้ของ · for_loc = ร้านที่เอาไป (คนละกิจการ) · ไม่มีใบกำกับ · ไม่อยู่ในบิล
--   ร้านที่เอาไป (WP-): Dr ต้นทุนตามหมวด / Cr เจ้าหนี้ระหว่างกิจการ (ร้านที่ให้)
--   ร้านที่ให้   (WI-): Dr ลูกหนี้ระหว่างกิจการ (ร้านที่เอา) / Cr ต้นทุนตามหมวดของตัวเอง (ลดต้นทุน — ยังไม่คิด VAT ขาย รอนักบัญชี)
--   จ่ายคืน inv_ic_payments: ร้านที่ค้าง (IP-) Dr เจ้าหนี้ / Cr เงินสด|ธนาคาร · ร้านที่ได้รับ (IR-) Dr เงินสด|ธนาคาร / Cr ลูกหนี้
--   source_type ของใบจ่ายคืน = 'wh_pay' (หน้ารายวันร้านลาบ/ก๋วยเตี๋ยว/GB/FT ไม่ลบทับ และเงินสดเข้า-ออกลิ้นชักขึ้นในหน้าร้าน)
-- รหัสบัญชี: ลูกหนี้ 114x-<ร้าน> · เจ้าหนี้ 210x-<ร้าน> · x = คู่ค้า LS1 NS2 FT3 GBK4 GBS5
--   ยกเว้นคู่เดิม: 1140-NS (NS ลูกหนี้ร้านลาบ) · 2100-LS (LS เจ้าหนี้ร้านก๋วยเตี๋ยว)

create or replace function public.ic_ent_name(p text) returns text language sql immutable as $$
  select case p when 'LS' then 'ร้านลาบ' when 'NS' then 'ร้านก๋วยเตี๋ยว' when 'FT' then 'โรงลูกชิ้น'
                when 'GBK' then 'เกด' when 'GBS' then 'ซัน' else p end $$;

create table if not exists public.inv_ic_accounts (
  entity text not null, counterparty text not null,
  recv_account text not null references accounts(code), pay_account text not null references accounts(code),
  primary key (entity, counterparty), check (entity <> counterparty));

with e(ent, d, nm) as (values ('LS','1','ร้านลาบ'),('NS','2','ร้านก๋วยเตี๋ยว'),('FT','3','โรงลูกชิ้น'),('GBK','4','ลูกชิ้นปิ้งเกด'),('GBS','5','ลูกชิ้นปิ้งซัน')),
pairs as (
  select a.ent, b.ent cp, b.nm cpn,
    case when a.ent='NS' and b.ent='LS' then '1140-NS' else '114'||b.d||'-'||a.ent end recv,
    case when a.ent='LS' and b.ent='NS' then '2100-LS' else '210'||b.d||'-'||a.ent end pay
  from e a cross join e b where a.ent <> b.ent),
ins_r as (insert into accounts(code, entity, name, account_type, normal_balance, is_active, notes)
  select recv, ent, 'ลูกหนี้ระหว่างกิจการ ('||cpn||')', 'asset', 'debit', true, 'ของที่'||cpn||'เอาไป (คิดราคาทุน) — หน้าคลังกลาง "เอาจากร้านอื่น"' from pairs
  on conflict (code) do nothing returning 1),
ins_p as (insert into accounts(code, entity, name, account_type, normal_balance, is_active, notes)
  select pay, ent, 'เจ้าหนี้ระหว่างกิจการ ('||cpn||')', 'liability', 'credit', true, 'ของที่เอามาจาก'||cpn||' (คิดราคาทุน) — หน้าคลังกลาง "เอาจากร้านอื่น"' from pairs
  on conflict (code) do nothing returning 1)
select (select count(*) from ins_r), (select count(*) from ins_p);

insert into inv_ic_accounts(entity, counterparty, recv_account, pay_account)
select a.ent, b.ent,
  case when a.ent='NS' and b.ent='LS' then '1140-NS' else '114'||b.d||'-'||a.ent end,
  case when a.ent='LS' and b.ent='NS' then '2100-LS' else '210'||b.d||'-'||a.ent end
from (values ('LS','1'),('NS','2'),('FT','3'),('GBK','4'),('GBS','5')) a(ent,d)
cross join (values ('LS','1'),('NS','2'),('FT','3'),('GBK','4'),('GBS','5')) b(ent,d)
where a.ent <> b.ent
on conflict (entity, counterparty) do nothing;

alter table inv_ic_accounts enable row level security;
drop policy if exists "authenticated read" on inv_ic_accounts;
create policy "authenticated read" on inv_ic_accounts for select to authenticated using (true);

-- ข้าวสวย: ค่าปกติเดิมไม่มี paid_entity (ระบบเดิมบังคับ NS เอง) → ใส่ให้ชัด
update inv_items set def_paid_entity = 'NS' where def_paid_from = 'ic' and def_paid_entity is null;

alter table inv_purchases drop constraint inv_purchases_check;
alter table inv_purchases add constraint inv_purchases_check check (
  (paid_from in ('pool','credit') and paid_entity is null)
  or (paid_from in ('drawer','transfer') and paid_entity is not null)
  or (paid_from = 'ic' and not has_tax_invoice and bill_id is null
      and paid_entity is not null and paid_entity in ('LS','NS','FT','GBK','GBS') and for_loc in ('ls','ns','factory','gbs','gbk')
      and paid_entity <> case for_loc when 'ls' then 'LS' when 'ns' then 'NS' when 'factory' then 'FT' when 'gbs' then 'GBS' when 'gbk' then 'GBK' end));

create or replace function public.wh_post_purchase(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare p record; it record; e text; ea record; pa record; va record; net numeric; vline numeric; own_vat boolean; acc text; cr_acc text; no6 text; dsc text; ic boolean; ica inv_ic_accounts%rowtype; icg inv_ic_accounts%rowtype;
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
  if ic then
    select * into ica from inv_ic_accounts where entity = e and counterparty = p.paid_entity;          -- ฝั่งร้านที่เอาไป
    select * into icg from inv_ic_accounts where entity = p.paid_entity and counterparty = e;          -- ฝั่งร้านที่ให้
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
    cr_acc := case when ic then ica.pay_account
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
  if ic then   -- ฝั่งร้านที่ให้ของ: ลูกหนี้ร้านที่เอาไป / ลดต้นทุนตามหมวดของตัวเอง
    perform wh_je(p.paid_entity, p.purchase_date, 'WI-' || no6,
      ic_ent_name(e) || 'เอาไป (ค้างรับ): ' || it.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(it.unit,''),
      'wh_purchase', p_id, jsonb_build_array(
      jsonb_build_object('a',icg.recv_account,'dr',p.amount,'cr',0,'m',null),
      jsonb_build_object('a',wh_cost_acc(p.item_id,p.paid_entity),'dr',0,'cr',p.amount,'m',it.name)));
  elsif p.paid_from in ('drawer','transfer') and pa.entity is not null and pa.entity is distinct from ea.entity then
    perform wh_je(pa.entity, p.purchase_date, 'WQ-' || no6, 'จ่ายแทน: ' || dsc, 'wh_pay', p_id, jsonb_build_array(
      jsonb_build_object('a',pa.equity_account,'dr',p.amount,'cr',0,'m',null),
      jsonb_build_object('a',case when p.paid_from = 'transfer' then coalesce(pa.bank_account, pa.cash_account) else pa.cash_account end,
                         'dr',0,'cr',p.amount,'m',null)));
  end if;
end $$;

-- ── จ่ายคืนหนี้ระหว่างร้าน ──
create table if not exists public.inv_ic_payments (
  id uuid primary key default gen_random_uuid(),
  pay_date date not null,
  payer text not null check (payer in ('LS','NS','FT','GBK','GBS')),      -- ร้านที่ค้าง (จ่ายคืน)
  payee text not null check (payee in ('LS','NS','FT','GBK','GBS')),      -- ร้านที่ได้รับคืน
  amount numeric(14,2) not null check (amount > 0),
  payer_via text not null default 'cash' check (payer_via in ('cash','bank')),
  payee_via text not null default 'cash' check (payee_via in ('cash','bank')),
  note text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid, updated_at timestamptz,
  check (payer <> payee));
alter table inv_ic_payments enable row level security;
drop policy if exists "authenticated full access" on inv_ic_payments;
create policy "authenticated full access" on inv_ic_payments for all to authenticated using (true) with check (true);

create or replace function public.wh_post_ic_pay(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare y record; a record; b record; pe record; re record; no6 text;
begin
  delete from journal_entries where source_id = p_id and source_type = 'wh_pay';
  select * into y from inv_ic_payments where id = p_id;
  if not found then return; end if;
  select * into a from inv_ic_accounts where entity = y.payer and counterparty = y.payee;
  select * into b from inv_ic_accounts where entity = y.payee and counterparty = y.payer;
  select * into pe from inv_entity_accounts where entity = y.payer;
  select * into re from inv_entity_accounts where entity = y.payee;
  no6 := to_char(y.pay_date,'YYMMDD') || '-' || upper(left(replace(p_id::text,'-',''),8));
  perform wh_je(y.payer, y.pay_date, 'IP-' || no6, 'จ่ายคืนหนี้' || ic_ent_name(y.payee) || coalesce(' · ' || nullif(y.note,''),''), 'wh_pay', p_id, jsonb_build_array(
    jsonb_build_object('a',a.pay_account,'dr',y.amount,'cr',0,'m',null),
    jsonb_build_object('a',case when y.payer_via = 'bank' then coalesce(pe.bank_account, pe.cash_account) else pe.cash_account end,'dr',0,'cr',y.amount,'m',null)));
  perform wh_je(y.payee, y.pay_date, 'IR-' || no6, 'รับคืนหนี้จาก' || ic_ent_name(y.payer) || coalesce(' · ' || nullif(y.note,''),''), 'wh_pay', p_id, jsonb_build_array(
    jsonb_build_object('a',case when y.payee_via = 'bank' then coalesce(re.bank_account, re.cash_account) else re.cash_account end,'dr',y.amount,'cr',0,'m',null),
    jsonb_build_object('a',b.recv_account,'dr',0,'cr',y.amount,'m',null)));
end $$;

create or replace function public.inv_ic_pay_after() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform wh_post_ic_pay(old.id); else perform wh_post_ic_pay(new.id); end if;
  return null;
end $$;
drop trigger if exists inv_ic_payments_log on inv_ic_payments;
create trigger inv_ic_payments_log before delete or update on inv_ic_payments for each row execute function inv_log_edit();
drop trigger if exists inv_ic_payments_post on inv_ic_payments;
create trigger inv_ic_payments_post after insert or update or delete on inv_ic_payments for each row execute function inv_ic_pay_after();

-- ยอดหนี้ระหว่างร้านทุกคู่ (ณ สิ้นวัน p_to) · owed = เจ้าหนี้ในสมุดร้านที่ค้าง · mirror = ลูกหนี้ในสมุดร้านที่ให้ (ควรเท่ากัน)
create or replace function public.ic_balances(p_to date) returns table(debtor text, creditor text, owed numeric, mirror numeric)
language sql stable security invoker set search_path = public as $$
  select a.entity, a.counterparty,
    round(coalesce((select sum(l.credit - l.debit) from journal_lines l join journal_entries j on j.id = l.entry_id
                    where l.account_code = a.pay_account and j.entry_date <= p_to),0),2),
    round(coalesce((select sum(l.debit - l.credit) from journal_lines l join journal_entries j on j.id = l.entry_id
                    where l.account_code = b.recv_account and j.entry_date <= p_to),0),2)
  from inv_ic_accounts a join inv_ic_accounts b on b.entity = a.counterparty and b.counterparty = a.entity
$$;
grant execute on function public.ic_balances(date) to authenticated;
grant execute on function public.ic_ent_name(text) to authenticated;
