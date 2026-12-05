-- 6 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 00:35): ตั้ง VAT ค้างจ่ายทุกกิจการ + จ่าย VAT (ภ.พ.30) ที่เมนู คชจ.คงที่ · เริ่ม ธ.ค. 2569
-- ร้านลาบ/ก๋วยเตี๋ยว/FT ลงยอดขายรวม VAT → สิ้นเดือนตั้งใบ VA-YYMM: Dr 4990-ร้าน (ภาษีขายในยอดขาย หักรายได้) / Cr ภาษีขาย
--   (หน้าร้านลาบ/ก๋วยเตี๋ยวไม่นับ 4990 เป็นรายได้ — ยังคิด VAT ประมาณการเหมือนเดิม ไม่หักซ้ำ)
-- ซัน/เกด แยก VAT ตอนปิดยอดขายอยู่แล้ว (2200-GBS/GBK) ไม่ตั้งซ้ำ
-- จ่าย VAT: Dr ภาษีขาย (ยอดค้าง ณ สิ้นเดือน) / Cr ภาษีซื้อ (หักได้ไม่เกินภาษีขาย ส่วนเกินยกไป) / Cr เงินสด-ธนาคาร
--   ส่วนต่างที่จ่ายจริง ≠ ระบบคิด → 6380-ร้าน ปรับปรุง VAT (ค่าปรับ/เงินเพิ่ม หรือ VAT ซื้อที่ระบบไม่มี เช่น ร้านลาบ)

alter table journal_entries drop constraint journal_entries_source_type_check;
alter table journal_entries add constraint journal_entries_source_type_check check (source_type = any (array['sales', 'purchase_cash',
  'purchase_transfer', 'purchase_credit', 'received_from_ns', 'cash_adjustment', 'other', 'staff_advance', 'payroll', 'monthly_expense',
  'ap_payment', 'wh_purchase', 'wh_pay', 'wh_draw', 'gb_sales', 'gb_expense', 'gb_goods', 'gb_variable', 'gb_cash_diff', 'cash_out',
  'vat_accrual', 'vat_payment']));

insert into accounts (code, entity, name, account_type, normal_balance, is_active, cost_group, notes) values
  ('4990-LS', 'LS', 'ภาษีขายที่รวมในยอดขาย (หักรายได้) - ร้านลาบ', 'revenue', 'debit', true, null, 'ใบ VA สิ้นเดือน (6 ธ.ค. 2569)'),
  ('4990-NS', 'NS', 'ภาษีขายที่รวมในยอดขาย (หักรายได้) - ร้านก๋วยเตี๋ยว', 'revenue', 'debit', true, null, 'ใบ VA สิ้นเดือน (6 ธ.ค. 2569)'),
  ('4990-FT', 'FT', 'ภาษีขายที่รวมในยอดขาย (หักรายได้) - โรงลูกชิ้น', 'revenue', 'debit', true, null, 'ใบ VA สิ้นเดือน (6 ธ.ค. 2569)'),
  ('2200-FT', 'FT', 'ภาษีขาย (VAT ขาย) - โรงลูกชิ้น', 'liability', 'credit', true, null, '6 ธ.ค. 2569')
on conflict (code) do nothing;
insert into accounts (code, entity, name, account_type, normal_balance, is_active, cost_group, notes)
select '6380-' || e.ent, e.ent, 'ปรับปรุง VAT (ค่าปรับ/เงินเพิ่ม/ส่วนต่าง) - ' || e.ename, 'expense', 'debit', true, 'waste_misc', 'จ่าย VAT (6 ธ.ค. 2569)'
from (values ('LS', 'ร้านลาบ'), ('NS', 'ร้านก๋วยเตี๋ยว'), ('FT', 'โรงลูกชิ้น'), ('GBS', 'ลูกชิ้นปิ้งซัน'), ('GBK', 'ลูกชิ้นปิ้งเกด')) e(ent, ename)
on conflict (code) do nothing;

create table if not exists public.vat_payments (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('LS', 'NS', 'FT', 'GBS', 'GBK')),
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  pay_date date not null,
  amount numeric not null check (amount >= 0),
  payment_method text not null default 'cash' check (payment_method in ('cash', 'transfer')),
  note text,
  journal_entry_id uuid references journal_entries(id) on delete set null,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (entity, period)
);
alter table vat_payments enable row level security;
drop policy if exists "authenticated full access" on vat_payments;
create policy "authenticated full access" on vat_payments for all to authenticated using (true) with check (true);

create or replace function public.vat_out_acc(p_ent text) returns text language sql immutable as
$$ select case when p_ent = 'LS' then '2200' else '2200-' || p_ent end $$;
create or replace function public.vat_in_acc(p_ent text) returns text language sql stable set search_path to 'public' as
$$ select code from accounts where code = '1150-' || p_ent $$;

-- ตั้ง VAT ขายสิ้นเดือน (ลบของเดิมแล้วตั้งใหม่ — เรียกซ้ำได้) · เฉพาะ LS/NS/FT ตั้งแต่ 2026-12
create or replace function public.wh_post_vat(p_ent text, p_period text) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare d_start date; d_end date; gross numeric; v numeric; v_no text;
begin
  if p_period !~ '^\d{4}-\d{2}$' then raise exception 'period ผิดรูปแบบ'; end if;
  if p_ent not in ('LS', 'NS', 'FT') or p_period < '2026-12' then return; end if;
  d_start := to_date(p_period || '-01', 'YYYY-MM-DD');
  d_end := (d_start + interval '1 month' - interval '1 day')::date;
  delete from journal_entries where entity = p_ent and entry_date = d_end and source_type = 'vat_accrual';
  select coalesce(sum(l.credit - l.debit), 0) into gross
    from journal_entries j join journal_lines l on l.entry_id = j.id
   where j.entity = p_ent and j.entry_date between d_start and d_end
     and l.account_code = any (case when p_ent = 'FT'
           then array['4010-FT', '4020-FT', '4030-FT', '4040-FT', '4050-FT', '4060-FT']
           else array['4010-' || p_ent, '4020-' || p_ent, '4030-' || p_ent, '4040-' || p_ent] end);
  v := round(gross * 7 / 107, 2);
  if v = 0 then return; end if;
  v_no := 'VA-' || right((extract(year from d_end)::int + 543)::text, 2) || to_char(d_end, 'MM');
  perform wh_je(p_ent, d_end, v_no, 'ตั้ง VAT ขาย (ยอดขาย×7/107) ' || p_period, 'vat_accrual', null,
    case when v > 0
      then jsonb_build_array(jsonb_build_object('a', '4990-' || p_ent, 'dr', v, 'cr', 0, 'm', 'ยอดขายรวม VAT ' || gross),
                             jsonb_build_object('a', vat_out_acc(p_ent), 'dr', 0, 'cr', v, 'm', null))
      else jsonb_build_array(jsonb_build_object('a', vat_out_acc(p_ent), 'dr', -v, 'cr', 0, 'm', null),
                             jsonb_build_object('a', '4990-' || p_ent, 'dr', 0, 'cr', -v, 'm', 'ยอดขายรวม VAT ' || gross)) end);
end $function$;

-- สถานะ VAT ของเดือน (ตั้ง VAT ขายใหม่ก่อน) · ค้าง = ภาษีขาย − ภาษีซื้อ ณ สิ้นเดือน (สะสม หลังหักที่จ่ายไปแล้ว)
create or replace function public.wh_vat_status(p_period text)
returns table(entity text, out_month numeric, in_month numeric, out_bal numeric, in_bal numeric,
              pay_id uuid, paid numeric, pay_date date, payment_method text, note text, later_paid boolean)
language plpgsql security definer set search_path to 'public' as $function$
declare d_start date; d_end date; e text;
begin
  d_start := to_date(p_period || '-01', 'YYYY-MM-DD');
  d_end := (d_start + interval '1 month' - interval '1 day')::date;
  foreach e in array array['LS', 'NS', 'FT'] loop perform wh_post_vat(e, p_period); end loop;
  return query
  select x.ent,
    round(coalesce(sum(l.credit - l.debit) filter (where l.account_code = vat_out_acc(x.ent) and j.entry_date >= d_start and coalesce(j.source_type,'') <> 'vat_payment'), 0), 2),
    round(coalesce(sum(l.debit - l.credit) filter (where l.account_code = vat_in_acc(x.ent) and j.entry_date >= d_start and coalesce(j.source_type,'') <> 'vat_payment'), 0), 2),
    round(coalesce(sum(l.credit - l.debit) filter (where l.account_code = vat_out_acc(x.ent)), 0), 2),
    round(coalesce(sum(l.debit - l.credit) filter (where l.account_code = vat_in_acc(x.ent)), 0), 2),
    p.id, p.amount, p.pay_date, p.payment_method, p.note,
    exists (select 1 from vat_payments q where q.entity = x.ent and q.period > p_period)
  from (values ('LS'), ('NS'), ('FT'), ('GBS'), ('GBK')) x(ent)
  left join journal_entries j on j.entity = x.ent and j.entry_date <= d_end
       and not (j.source_type = 'vat_payment' and j.source_id is not distinct from (select id from vat_payments where vat_payments.entity = x.ent and period = p_period))
  left join journal_lines l on l.entry_id = j.id and l.account_code in (vat_out_acc(x.ent), vat_in_acc(x.ent))
  left join vat_payments p on p.entity = x.ent and p.period = p_period
  group by x.ent, p.id, p.amount, p.pay_date, p.payment_method, p.note;
end $function$;

-- บันทึก/แก้ การจ่าย VAT ของเดือน (1 ร้าน 1 ครั้งต่อเดือน) — ล้างภาษีขาย/ภาษีซื้อสะสม ณ สิ้นเดือนนั้น
create or replace function public.wh_vat_pay(p_ent text, p_period text, p_date date, p_amount numeric, p_method text, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare d_end date; v_id uuid; ob numeric; ib numeric; cin numeric; diff numeric; ea record; pay_acc text; lines jsonb; v_no text;
begin
  if p_ent not in ('LS', 'NS', 'FT', 'GBS', 'GBK') then raise exception 'ไม่รู้จักกิจการ %', p_ent; end if;
  if coalesce(p_amount, -1) < 0 then raise exception 'ใส่ยอดที่จ่าย'; end if;
  if exists (select 1 from vat_payments where entity = p_ent and period > p_period) then
    raise exception 'มีการจ่าย VAT เดือนหลังจากนี้แล้ว — ลบเดือนหลังก่อนถึงแก้เดือนนี้ได้'; end if;
  d_end := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date;
  perform wh_post_vat(p_ent, p_period);
  insert into vat_payments(entity, period, pay_date, amount, payment_method, note)
    values (p_ent, p_period, p_date, round(p_amount, 2), coalesce(p_method, 'cash'), nullif(trim(p_note), ''))
    on conflict (entity, period) do update set pay_date = excluded.pay_date, amount = excluded.amount,
      payment_method = excluded.payment_method, note = excluded.note
    returning id into v_id;
  update vat_payments set journal_entry_id = null where id = v_id;
  delete from journal_entries where source_type = 'vat_payment' and source_id = v_id;
  select coalesce(sum(l.credit - l.debit) filter (where l.account_code = vat_out_acc(p_ent)), 0),
         coalesce(sum(l.debit - l.credit) filter (where l.account_code = vat_in_acc(p_ent)), 0)
    into ob, ib
    from journal_entries j join journal_lines l on l.entry_id = j.id
   where j.entity = p_ent and j.entry_date <= d_end;
  ob := round(greatest(ob, 0), 2); ib := round(greatest(ib, 0), 2);
  cin := least(ib, ob);                                  -- ภาษีซื้อหักได้ไม่เกินภาษีขาย ส่วนเกินยกไปเดือนหน้า
  diff := round(p_amount - (ob - cin), 2);               -- + จ่ายมากกว่าที่ระบบคิด (ค่าปรับ) / − จ่ายน้อยกว่า
  select * into ea from inv_entity_accounts where entity = p_ent;
  pay_acc := case when p_method = 'transfer' and ea.bank_account is not null then ea.bank_account else ea.cash_account end;
  lines := jsonb_build_array(jsonb_build_object('a', vat_out_acc(p_ent), 'dr', ob, 'cr', 0, 'm', 'ภาษีขายสะสม'));
  if cin > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', vat_in_acc(p_ent), 'dr', 0, 'cr', cin, 'm', 'ภาษีซื้อหักได้')); end if;
  if p_amount > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', pay_acc, 'dr', 0, 'cr', round(p_amount, 2), 'm', 'จ่าย VAT')); end if;
  if diff > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', '6380-' || p_ent, 'dr', diff, 'cr', 0, 'm', 'จ่ายมากกว่าระบบคิด'));
  elsif diff < 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', '6380-' || p_ent, 'dr', 0, 'cr', -diff, 'm', 'จ่ายน้อยกว่าระบบคิด')); end if;
  if ob = 0 and cin = 0 and p_amount = 0 then return; end if;
  v_no := 'VP-' || right((extract(year from d_end)::int + 543)::text, 2) || to_char(d_end, 'MM');
  perform wh_je(p_ent, p_date, v_no, 'จ่าย VAT (ภ.พ.30) ' || p_period, 'vat_payment', v_id, lines);
  update vat_payments set journal_entry_id = (select id from journal_entries where source_type = 'vat_payment' and source_id = v_id limit 1) where id = v_id;
end $function$;

create or replace function public.wh_vat_unpay(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare r record;
begin
  select * into r from vat_payments where id = p_id;
  if not found then return; end if;
  if exists (select 1 from vat_payments where entity = r.entity and period > r.period) then
    raise exception 'มีการจ่าย VAT เดือนหลังจากนี้แล้ว — ลบเดือนหลังก่อน'; end if;
  update vat_payments set journal_entry_id = null where id = p_id;
  delete from journal_entries where source_type = 'vat_payment' and source_id = p_id;
  delete from vat_payments where id = p_id;
end $function$;

grant execute on function public.wh_post_vat(text, text), public.wh_vat_status(text),
  public.wh_vat_pay(text, text, date, numeric, text, text), public.wh_vat_unpay(uuid) to authenticated;
