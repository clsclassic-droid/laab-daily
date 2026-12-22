-- 61) รายการเข้า-ออกบัญชีธนาคาร ลงที่เดียวในแท็บบัญชีธนาคาร (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:45 · ขั้น 2)
--   out = ถอนออก (กองกลาง หรือบัญชีส่วนตัว)        Dr 3020 / Cr ธนาคาร
--   in = เติมเงินเข้า (กองกลาง หรือบัญชีส่วนตัว)    Dr ธนาคาร / Cr 3010
--   xfer = โอนไปบัญชีอื่น · ร้านเดียวกันใบเดียว · ต่างร้านตั้งหนี้ระหว่างร้าน (2 ใบ)
--   fee = ค่าธรรมเนียม Dr 6900 · interest = ดอกเบี้ยรับ Cr 4900
--   recv = Grab (1021 ↔ 1030) / ไทยช่วยไทย (1022 ↔ 1031) โอนเข้า · ส่วนต่างจากยอดขายค้างในลูกหนี้ (บอสเลือก ก)
--   writeoff = ตัดยอดค้างลูกหนี้ (บวก = ตัดเป็นค่าใช้จ่าย 6900 · ลบ = เกิน เข้ารายได้อื่น 4900) ไม่แตะยอดธนาคาร
alter table public.journal_entries drop constraint journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check check (source_type = any (array[
  'sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other','staff_advance','payroll',
  'monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw','gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff','cash_out',
  'vat_accrual','vat_payment','gb_wage','gb_wage_pay','wage_deferred','wage_payout','ft_wage','ft_wage_pay','shop_count','wage_ic',
  'gb_tr_ft','gb_bank_out','gb_bank_adj','bank_move']));

create table if not exists public.bank_moves (
  id uuid primary key default gen_random_uuid(),
  code text not null references bank_accounts(code),
  move_date date not null,
  kind text not null check (kind in ('out','in','xfer','fee','interest','recv','writeoff')),
  amount numeric not null check (amount > 0 or (kind = 'writeoff' and amount <> 0)),
  to_code text references bank_accounts(code),
  pbank_id uuid references personal_banks(id) on delete restrict,
  sales_from date, sales_to date,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check ((kind = 'xfer') = (to_code is not null)), check (to_code is distinct from code),
  check (pbank_id is null or kind in ('out','in')),
  check ((sales_from is null) = (sales_to is null) and sales_from <= sales_to)
);
create index if not exists bank_moves_code_date on bank_moves(code, move_date);
create index if not exists bank_moves_pbank on bank_moves(pbank_id) where pbank_id is not null;
alter table bank_moves enable row level security;
-- อ่านได้อย่างเดียว: เพิ่ม/ลบ ต้องผ่านฟังก์ชันข้างล่าง (ใบบัญชีจะได้ตรงกันเสมอ)
drop policy if exists "authenticated read" on bank_moves;
create policy "authenticated read" on bank_moves for select to authenticated using (true);

create or replace function public.bank_move_save(p_code text, p_date date, p_kind text, p_amount numeric, p_to_code text default null,
  p_pbank uuid default null, p_from date default null, p_to date default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare e text := bank_entity(p_code); e2 text := bank_entity(p_to_code); amt numeric := round(p_amount, 2); v_id uuid; v_no text; ar text; pb text;
  nt text := nullif(btrim(p_note), ''); icr text; icp text;
begin
  if not exists (select 1 from bank_accounts where code = p_code) then raise exception 'ไม่รู้จักบัญชี %', p_code; end if;
  if p_date is null then raise exception 'ใส่วันที่'; end if;
  if amt is null or amt = 0 or (amt < 0 and p_kind <> 'writeoff') then raise exception 'ใส่ยอดเงิน'; end if;
  ar := case when p_code like '1021-%' then '1030-' || e when p_code like '1022-%' then '1031-' || e end;
  if p_kind in ('recv', 'writeoff') and ar is null then raise exception 'ใช้ได้เฉพาะบัญชี Grab / ไทยช่วยไทย'; end if;
  perform wage_ic_lock(e, p_date);
  if p_kind = 'xfer' and e2 is distinct from e then perform wage_ic_lock(e2, p_date); end if;
  if p_pbank is not null then select name into pb from personal_banks where id = p_pbank; end if;
  insert into bank_moves(code, move_date, kind, amount, to_code, pbank_id, sales_from, sales_to, note)
    values (p_code, p_date, p_kind, amt, p_to_code, p_pbank, case when p_kind = 'recv' then p_from end, case when p_kind = 'recv' then p_to end, nt) returning id into v_id;
  v_no := 'BM-' || to_char(p_date, 'YYMMDD') || '-' || left(v_id::text, 8);
  nt := coalesce(' · ' || nt, '');
  if p_kind = 'out' then
    perform wh_je(e, p_date, v_no, 'ถอนเงินธนาคารออก — ' || coalesce('เข้าบัญชีส่วนตัว ' || pb, 'เข้ากองกลาง') || nt, 'bank_move', v_id, jsonb_build_array(
      jsonb_build_object('a', '3020-' || e, 'dr', amt, 'cr', 0), jsonb_build_object('a', p_code, 'dr', 0, 'cr', amt)));
  elsif p_kind = 'in' then
    perform wh_je(e, p_date, v_no, 'เติมเงินเข้าบัญชี — จาก' || coalesce('บัญชีส่วนตัว ' || pb, 'กองกลาง') || nt, 'bank_move', v_id, jsonb_build_array(
      jsonb_build_object('a', p_code, 'dr', amt, 'cr', 0), jsonb_build_object('a', '3010-' || e, 'dr', 0, 'cr', amt)));
  elsif p_kind = 'fee' then
    perform wh_je(e, p_date, v_no, 'ค่าธรรมเนียมธนาคาร' || nt, 'bank_move', v_id, jsonb_build_array(
      jsonb_build_object('a', '6900-' || e, 'dr', amt, 'cr', 0), jsonb_build_object('a', p_code, 'dr', 0, 'cr', amt)));
  elsif p_kind = 'interest' then
    perform wh_je(e, p_date, v_no, 'ดอกเบี้ยรับ' || nt, 'bank_move', v_id, jsonb_build_array(
      jsonb_build_object('a', p_code, 'dr', amt, 'cr', 0), jsonb_build_object('a', '4900-' || e, 'dr', 0, 'cr', amt)));
  elsif p_kind = 'recv' then
    perform wh_je(e, p_date, v_no, case when p_code like '1021-%' then 'Grab' else 'ไทยช่วยไทย' end || ' โอนเงินเข้า'
      || case when p_from is null then '' when p_from = p_to then ' (ยอดขาย ' || th_date_short(p_from) || ')' else ' (ยอดขาย ' || th_date_short(p_from) || ' – ' || th_date_short(p_to) || ')' end || nt,
      'bank_move', v_id, jsonb_build_array(jsonb_build_object('a', p_code, 'dr', amt, 'cr', 0), jsonb_build_object('a', ar, 'dr', 0, 'cr', amt)));
  elsif p_kind = 'writeoff' then
    perform wh_je(e, p_date, v_no, 'ตัดยอดค้าง ' || case when p_code like '1021-%' then 'Grab' else 'ไทยช่วยไทย' end || nt, 'bank_move', v_id,
      case when amt > 0 then jsonb_build_array(jsonb_build_object('a', '6900-' || e, 'dr', amt, 'cr', 0), jsonb_build_object('a', ar, 'dr', 0, 'cr', amt))
      else jsonb_build_array(jsonb_build_object('a', ar, 'dr', -amt, 'cr', 0), jsonb_build_object('a', '4900-' || e, 'dr', 0, 'cr', -amt)) end);
  elsif p_kind = 'xfer' then
    if e2 = e then
      perform wh_je(e, p_date, v_no, 'โอนระหว่างบัญชีร้าน' || nt, 'bank_move', v_id, jsonb_build_array(
        jsonb_build_object('a', p_to_code, 'dr', amt, 'cr', 0), jsonb_build_object('a', p_code, 'dr', 0, 'cr', amt)));
    else
      select recv_account into icr from inv_ic_accounts where entity = e and counterparty = e2;
      select pay_account into icp from inv_ic_accounts where entity = e2 and counterparty = e;
      if icr is null or icp is null then raise exception 'ไม่มีบัญชีหนี้ระหว่าง % กับ %', ic_ent_name(e), ic_ent_name(e2); end if;
      perform wh_je(e, p_date, v_no, 'โอนเงินให้' || ic_ent_name(e2) || ' (ตั้งหนี้ระหว่างร้าน)' || nt, 'bank_move', v_id, jsonb_build_array(
        jsonb_build_object('a', icr, 'dr', amt, 'cr', 0), jsonb_build_object('a', p_code, 'dr', 0, 'cr', amt)));
      perform wh_je(e2, p_date, v_no, 'รับเงินโอนจาก' || ic_ent_name(e) || ' (ตั้งหนี้ระหว่างร้าน)' || nt, 'bank_move', v_id, jsonb_build_array(
        jsonb_build_object('a', p_to_code, 'dr', amt, 'cr', 0), jsonb_build_object('a', icp, 'dr', 0, 'cr', amt)));
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.bank_move_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m bank_moves;
begin
  select * into m from bank_moves where id = p_id;
  if not found then raise exception 'ไม่พบรายการ (อาจถูกลบไปแล้ว)'; end if;
  perform wage_ic_lock(bank_entity(m.code), m.move_date);
  if m.to_code is not null then perform wage_ic_lock(bank_entity(m.to_code), m.move_date); end if;
  delete from journal_entries where source_type = 'bank_move' and source_id = p_id;
  delete from bank_moves where id = p_id;
end $$;

-- ยอดขาย Grab/ไทยช่วยไทย ช่วงวันที่เลือก · ที่ลงรับแล้วของช่วงที่ซ้อนกัน · ยอดค้างรับทั้งหมด
create or replace function public.bank_recv_info(p_code text, p_from date, p_to date)
returns table(sales numeric, got numeric, due numeric)
language sql stable set search_path = public as $$
  with a as (select case when p_code like '1021-%' then '1030-' when p_code like '1022-%' then '1031-' end || bank_entity(p_code) ar)
  select
    (select coalesce(sum(l.debit - l.credit), 0) from journal_lines l join journal_entries e on e.id = l.entry_id, a
      where l.account_code = a.ar and e.source_type = 'sales' and e.entry_date between p_from and p_to),
    (select coalesce(sum(m.amount), 0) from bank_moves m where m.code = p_code and m.kind = 'recv' and m.sales_from <= p_to and m.sales_to >= p_from),
    (select coalesce(sum(l.debit - l.credit), 0) from journal_lines l, a where l.account_code = a.ar) $$;

do $$ declare f text; begin
  foreach f in array array['bank_move_save(text,date,text,numeric,text,uuid,date,date,text)', 'bank_move_delete(uuid)', 'bank_recv_info(text,date,date)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop; end $$;

create or replace function public.bank_ledger(p_code text, p_from date, p_to date)
returns table(line_id uuid, entry_id uuid, entry_date date, voucher_no text, description text, source_type text, source_id uuid, entity text, amt numeric, created_at timestamptz, src_kind text)
language sql stable set search_path to 'public' as $function$
  select l.id, e.id, e.entry_date, e.voucher_no, e.description, e.source_type, e.source_id, e.entity, l.debit - l.credit, e.created_at,
    case when e.source_id is null then null
         when e.source_type = 'bank_move' then 'bankmove'
         when exists (select 1 from inv_purchases p where p.id = e.source_id) then 'purchase'
         when exists (select 1 from inv_ic_payments y where y.id = e.source_id) then 'icpay' end
  from journal_lines l join journal_entries e on e.id = l.entry_id
  where l.account_code = p_code and e.entry_date between p_from and p_to and (l.debit <> 0 or l.credit <> 0)
$function$;

create or replace function public.pbank_lines(p_id uuid, p_from date, p_to date)
returns table(line_id uuid, entry_date date, description text, src_kind text, source_id uuid, entity text, amt numeric, created_at timestamptz)
language sql stable set search_path to 'public' as $function$
  select p.id, p.purchase_date,
    'ซื้อ ' || i.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(i.unit, '') || coalesce(' · ' || p.vendor_name, ''),
    'purchase'::text, p.id, null::text, -p.amount, p.created_at
  from inv_purchases p join inv_items i on i.id = p.item_id
  where p.personal_bank_id = p_id and p.purchase_date between p_from and p_to
  union all
  select c.id, c.count_date, 'ถอนเงินจากบัญชีร้าน', 'shop'::text, c.id, c.entity, c.bank_out, c.created_at
  from cash_counts c where c.bank_out_to = p_id and coalesce(c.bank_out, 0) <> 0 and c.count_date between p_from and p_to
  union all
  select b.id, b.move_date, case when b.kind = 'out' then 'ถอนเงินจากบัญชีร้าน' else 'เติมเงินเข้าบัญชีร้าน' end || coalesce(' · ' || b.note, ''),
    'bankmove'::text, b.id, bank_entity(b.code), case when b.kind = 'out' then b.amount else -b.amount end, b.created_at
  from bank_moves b where b.pbank_id = p_id and b.move_date between p_from and p_to
  union all
  select m.id, m.move_date, coalesce(nullif(btrim(m.note), ''), case when m.amount > 0 then 'เงินเข้า' else 'เงินออก' end),
    'manual'::text, m.id, null::text, m.amount, m.created_at
  from personal_bank_moves m where m.bank_id = p_id and m.move_date between p_from and p_to
$function$;
