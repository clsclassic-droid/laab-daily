-- 62 (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 16:14 ข้อ 5): คชจ.คงที่ เลือกได้ว่าจ่ายจากไหน
--   payment_method: cash = เงินสดร้านนั้น (บ้าน = เงินสด/กองกลาง) · pool = กองกลาง · transfer = โอน
--   โอน: personal_bank_id = บัญชีส่วนตัว · pay_entity = บัญชีร้านที่จ่าย (ว่าง = ร้านตัวเอง · ซันไม่มีบัญชี = โรงงาน)
--   ใบ ME-YYMM = เงินสด + กองกลาง/ส่วนตัว · รายการโอนจากบัญชีร้าน = ใบแยก ME-YYMM-<รหัส> (source_id = แถว)
--   ร้านอื่นจ่าย: ตั้งหนี้ระหว่างร้าน + ใบฝั่งร้านที่จ่าย MP-… (source_type monthly_pay) · ทุกใบลงวันสิ้นเดือนเหมือนเดิม
--   หน้าบัญชีธนาคารนับตาม "วันที่โอน" (pay_date) ไม่ใช่วันลงใบ
alter table public.monthly_expenses add column if not exists pay_entity text check (pay_entity in ('LS','NS','FT','GBK')),
  add column if not exists personal_bank_id uuid references public.personal_banks(id);
alter table public.home_fixed add column if not exists pay_entity text check (pay_entity in ('LS','NS','FT','GBK')),
  add column if not exists personal_bank_id uuid references public.personal_banks(id), add column if not exists pay_date date;

alter table public.journal_entries drop constraint if exists journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check check (source_type = any (array['sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other','staff_advance','payroll','monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw','gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff','cash_out','vat_accrual','vat_payment','gb_wage','gb_wage_pay','wage_deferred','wage_payout','ft_wage','ft_wage_pay','shop_count','wage_ic','gb_tr_ft','gb_bank_out','gb_bank_adj','bank_move','monthly_pay']));

create or replace function public.wh_post_monthly(p_ent text, p_period text) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare d_end date; ea record; pa record; r record; v_no text; no6 text; cash numeric := 0; eq numeric := 0; lines jsonb := '[]'::jsonb; v_id uuid; payer text; icp text; icr text; dsc text; cr_acc text;
begin
  if p_period !~ '^\d{4}-\d{2}$' then raise exception 'period ผิดรูปแบบ'; end if;
  if exists (select 1 from monthly_expenses where entity = p_ent and period = p_period and is_closed) then return; end if;
  select * into ea from inv_entity_accounts where entity = p_ent;
  if not found then raise exception 'ไม่รู้จักกิจการ %', p_ent; end if;
  d_end := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date;
  no6 := right((extract(year from d_end)::int + 543)::text, 2) || to_char(d_end, 'MM'); v_no := 'ME-' || no6;
  update monthly_expenses set journal_entry_id = null where entity = p_ent and period = p_period;
  delete from journal_entries where entity = p_ent and entry_date = d_end and source_type = 'monthly_expense';
  delete from journal_entries where source_type = 'monthly_pay' and source_id in (select id from monthly_expenses where entity = p_ent and period = p_period);
  for r in select m.*, a.name acc_name from monthly_expenses m join accounts a on a.code = m.account_code
           where m.entity = p_ent and m.period = p_period and m.amount > 0 order by m.account_code loop
    if r.payment_method <> 'transfer' or r.personal_bank_id is not null then
      lines := lines || jsonb_build_array(jsonb_build_object('a', r.account_code, 'dr', r.amount, 'cr', 0, 'm', null));
      if r.payment_method = 'cash' then cash := cash + r.amount; else eq := eq + r.amount; end if;
      continue;
    end if;
    payer := coalesce(r.pay_entity, case when ea.bank_account is null then 'FT' else p_ent end);
    select * into pa from inv_entity_accounts where entity = payer;
    if pa.bank_account is null then raise exception '%ไม่มีบัญชีธนาคาร', ic_ent_name(payer); end if;
    dsc := 'คชจ.คงที่ ' || p_period || ': ' || r.acc_name;
    if payer = p_ent then cr_acc := pa.bank_account;
    else
      select pay_account into icp from inv_ic_accounts where entity = p_ent and counterparty = payer;
      select recv_account into icr from inv_ic_accounts where entity = payer and counterparty = p_ent;
      if icp is null or icr is null then raise exception 'ไม่มีบัญชีหนี้ระหว่าง % กับ %', ic_ent_name(p_ent), ic_ent_name(payer); end if;
      cr_acc := icp;
      perform wh_je(payer, d_end, 'MP-' || no6 || '-' || split_part(r.account_code, '-', 1) || '-' || p_ent, 'จ่ายแทน' || ic_ent_name(p_ent) || ' (ค้างรับ) ' || dsc, 'monthly_pay', r.id, jsonb_build_array(
        jsonb_build_object('a', icr, 'dr', r.amount, 'cr', 0, 'm', null), jsonb_build_object('a', pa.bank_account, 'dr', 0, 'cr', r.amount, 'm', null)));
    end if;
    perform wh_je(p_ent, d_end, v_no || '-' || split_part(r.account_code, '-', 1), dsc || case when payer <> p_ent then ' (' || ic_ent_name(payer) || 'โอนจ่าย ค้างจ่าย)' else '' end, 'monthly_expense', r.id, jsonb_build_array(
      jsonb_build_object('a', r.account_code, 'dr', r.amount, 'cr', 0, 'm', null), jsonb_build_object('a', cr_acc, 'dr', 0, 'cr', r.amount, 'm', null)));
    update monthly_expenses set journal_entry_id = (select id from journal_entries where entity = p_ent and source_type = 'monthly_expense' and source_id = r.id limit 1) where id = r.id;
  end loop;
  if cash + eq > 0 then
    if cash > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', ea.cash_account, 'dr', 0, 'cr', cash, 'm', null)); end if;
    if eq > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', ea.equity_account, 'dr', 0, 'cr', eq, 'm', 'กองกลาง/บัญชีส่วนตัวจ่าย')); end if;
    perform wh_je(p_ent, d_end, v_no, 'ค่าใช้จ่ายรายเดือน ' || p_period, 'monthly_expense', null, lines);
    select id into v_id from journal_entries where entity = p_ent and voucher_no = v_no;
    update monthly_expenses set journal_entry_id = v_id where entity = p_ent and period = p_period and journal_entry_id is null;
  end if;
end $function$;

-- บ้าน: ไม่ลงบัญชีกิจการไหน ยกเว้นโอนจากบัญชีร้าน = ร้านจ่ายแทน (Dr ทุนเจ้าของ / Cr ธนาคาร) เหมือนหน้ารายจ่าย
create or replace function public.wh_post_home_fixed(p_period text) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare d_end date; r record; pa record; nm text;
begin
  if p_period !~ '^\d{4}-\d{2}$' then raise exception 'period ผิดรูปแบบ'; end if;
  d_end := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date;
  delete from journal_entries where source_type = 'monthly_pay' and source_id in (select id from home_fixed where period = p_period);
  for r in select * from home_fixed where period = p_period and amount > 0 and payment_method = 'transfer' and pay_entity is not null and personal_bank_id is null loop
    select * into pa from inv_entity_accounts where entity = r.pay_entity;
    if pa.bank_account is null then raise exception '%ไม่มีบัญชีธนาคาร', ic_ent_name(r.pay_entity); end if;
    nm := home_fixed_name(r.kind);
    perform wh_je(r.pay_entity, coalesce(r.pay_date, d_end), 'MP-' || right((extract(year from d_end)::int + 543)::text, 2) || to_char(d_end, 'MM') || '-' || r.kind || '-HOME',
      'จ่ายแทนบ้าน คชจ.คงที่ ' || p_period || ': ' || nm, 'monthly_pay', r.id, jsonb_build_array(
      jsonb_build_object('a', pa.equity_account, 'dr', r.amount, 'cr', 0, 'm', null), jsonb_build_object('a', pa.bank_account, 'dr', 0, 'cr', r.amount, 'm', null)));
  end loop;
end $function$;
create or replace function public.home_fixed_name(p text) returns text language sql immutable as $function$
  select case p when 'rent' then 'ค่าเช่า' when 'elec' then 'ค่าไฟ' when 'water' then 'ค่าน้ำ' when 'net' then 'ค่าเน็ต/โทรศัพท์' when 'acct' then 'ค่าทำบัญชี' when 'pit' then 'ภาษีบุคคลธรรมดา' else p end $function$;
revoke all on function public.wh_post_home_fixed(text) from public, anon;
grant execute on function public.wh_post_home_fixed(text) to authenticated, service_role;

-- วันที่เงินออกจริงของใบ คชจ.คงที่ (วันที่โอน) — ใช้เฉพาะหน้าบัญชีธนาคาร
create or replace function public.bank_entry_date(p_type text, p_src uuid, p_date date) returns date
language sql stable set search_path to 'public' as $function$
  select case when p_type in ('monthly_expense', 'monthly_pay') and p_src is not null then coalesce((select m.pay_date from monthly_expenses m where m.id = p_src), p_date) else p_date end $function$;

create or replace function public.bank_ledger(p_code text, p_from date, p_to date)
returns table(line_id uuid, entry_id uuid, entry_date date, voucher_no text, description text, source_type text, source_id uuid, entity text, amt numeric, created_at timestamptz, src_kind text)
language sql stable set search_path to 'public' as $function$
  select l.id, e.id, x.d, e.voucher_no, e.description, e.source_type, e.source_id, e.entity, l.debit - l.credit, e.created_at,
    case when e.source_id is null then null
         when e.source_type = 'bank_move' then 'bankmove'
         when e.source_type in ('monthly_expense', 'monthly_pay') then 'fixed'
         when exists (select 1 from inv_purchases p where p.id = e.source_id) then 'purchase'
         when exists (select 1 from inv_ic_payments y where y.id = e.source_id) then 'icpay' end
  from journal_lines l join journal_entries e on e.id = l.entry_id
  cross join lateral (select bank_entry_date(e.source_type, e.source_id, e.entry_date) d) x
  where l.account_code = p_code and x.d between p_from and p_to and (l.debit <> 0 or l.credit <> 0)
$function$;

create or replace function public.bank_moved_before(p_code text, p_from date, p_date date) returns numeric
language sql stable set search_path to 'public' as $function$
  select coalesce(sum(l.debit - l.credit), 0) from journal_lines l join journal_entries e on e.id = l.entry_id
  cross join lateral (select bank_entry_date(e.source_type, e.source_id, e.entry_date) d) x
  where l.account_code = p_code and x.d >= p_from and x.d < p_date
$function$;

create or replace function public.bank_summary(p_to date)
returns table(code text, name text, bank_name text, last4 text, note text, open_date date, open_balance numeric, sys_balance numeric, n_lines bigint, rec_date date, rec_balance numeric, sys_at_rec numeric)
language sql stable set search_path to 'public' as $function$
  select b.code, a.name, b.bank_name, b.last4, b.note, b.open_date, b.open_balance,
    case when b.open_date is null then null else b.open_balance + coalesce(m.amt, 0) end,
    coalesce(m.n, 0), r.rec_date, r.balance,
    case when b.open_date is null or r.rec_date is null then null
      else b.open_balance + coalesce((select sum(l.debit - l.credit) from journal_lines l join journal_entries e on e.id = l.entry_id
        cross join lateral (select bank_entry_date(e.source_type, e.source_id, e.entry_date) d) x
        where l.account_code = b.code and x.d >= b.open_date and x.d <= r.rec_date), 0) end
  from bank_accounts b join accounts a on a.code = b.code
  left join lateral (select sum(l.debit - l.credit) amt, count(*) n from journal_lines l join journal_entries e on e.id = l.entry_id
     cross join lateral (select bank_entry_date(e.source_type, e.source_id, e.entry_date) d) x
     where l.account_code = b.code and x.d <= p_to and x.d >= coalesce(b.open_date, date '1900-01-01')) m on true
  left join lateral (select x.rec_date, x.balance from bank_recorded(b.code, coalesce(b.open_date, date '1900-01-01'), p_to) x
     order by x.rec_date desc limit 1) r on true
  order by b.code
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
  select f.id, f.d, 'คชจ.คงที่ ' || f.period || ': ' || f.nm, 'fixed'::text, f.id, f.entity, -f.amount, f.updated_at
  from (select m.id, m.period, m.entity, m.amount, m.updated_at, a.name nm, coalesce(m.pay_date, (to_date(m.period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date) d
          from monthly_expenses m join accounts a on a.code = m.account_code where m.personal_bank_id = p_id and m.payment_method = 'transfer' and m.amount > 0
        union all
        select h.id, h.period, null, h.amount, h.updated_at, home_fixed_name(h.kind) || ' (บ้าน)', coalesce(h.pay_date, (to_date(h.period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date)
          from home_fixed h where h.personal_bank_id = p_id and h.payment_method = 'transfer' and h.amount > 0) f
  where f.d between p_from and p_to
  union all
  select m.id, m.move_date, coalesce(nullif(btrim(m.note), ''), case when m.amount > 0 then 'เงินเข้า' else 'เงินออก' end),
    'manual'::text, m.id, null::text, m.amount, m.created_at
  from personal_bank_moves m where m.bank_id = p_id and m.move_date between p_from and p_to
$function$;

-- ตัดยอดระหว่างร้าน: คชจ.คงที่ที่ร้านอื่นจ่ายแทน เป็นค่าใช้จ่ายจริง ไม่ใช่ซื้อขายในเครือ
create or replace function public.wh_overview_ic(p_from date, p_to date) returns table(entity text, ic_sales numeric, ic_cost numeric)
language sql stable set search_path to 'public' as $function$
  with ent as (
    select e.id, e.entity,
      bool_or(l.account_code ~ '^114[0-5]-') has_ar,
      bool_or(l.account_code ~ '^210[0-5]-') has_ap,
      bool_or(l.account_code like '4%') has_rev
    from journal_entries e join journal_lines l on l.entry_id = e.id
    where e.entry_date between p_from and p_to and coalesce(e.source_type, '') not in ('gb_sales', 'monthly_expense', 'monthly_pay')
    group by e.id, e.entity
    having bool_or(l.account_code ~ '^(114[0-5]|210[0-5])-')
  )
  select x.entity,
    round(coalesce(sum(l.debit - l.credit) filter (where x.has_ar and x.has_rev and l.account_code ~ '^114[0-5]-'), 0), 2),
    round(coalesce(sum(l.debit - l.credit) filter (where x.has_ap and (l.account_code like '5%' or l.account_code like '6%')), 0)
        - coalesce(sum(l.credit - l.debit) filter (where x.has_ar and not x.has_rev and (l.account_code like '5%' or l.account_code like '6%')), 0), 2)
  from ent x join journal_lines l on l.entry_id = x.id
  group by x.entity order by x.entity
$function$;
