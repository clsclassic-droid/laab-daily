-- 59) ซัน: ลูกค้าโอนเข้าบัญชีโรงงาน ลงบัญชีฝั่งโรงลูกชิ้นไม่ได้ (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 13:07)
--   ก) constraint ไม่มี gb_tr_ft / gb_bank_out / gb_bank_adj → ปิดยอดซันที่มีเงินโอน insert ใบ T ไม่ผ่าน และหยุดก่อนลงต้นทุนไม้ (ใบ F)
--      *** เพิ่ม source_type ใหม่ในหน้าเว็บเมื่อไร ต้องเพิ่มที่นี่ด้วย (test_source_types.py ตรวจให้) ***
--   ข) ใบ gb_sales ที่มีลูกหนี้ 1143-GBS = ขายลูกค้าจริง (เงินไปเข้าบัญชีโรงงาน) ไม่ใช่ขายในเครือ
alter table public.journal_entries drop constraint journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check check (source_type = any (array[
  'sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other','staff_advance','payroll',
  'monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw','gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff','cash_out',
  'vat_accrual','vat_payment','gb_wage','gb_wage_pay','wage_deferred','wage_payout','ft_wage','ft_wage_pay','shop_count','wage_ic',
  'gb_tr_ft','gb_bank_out','gb_bank_adj']));

create or replace function public.wh_overview_ic(p_from date, p_to date)
returns table(entity text, ic_sales numeric, ic_cost numeric)
language sql stable set search_path to 'public' as $function$
  with ent as (
    select e.id, e.entity,
      bool_or(l.account_code ~ '^114[0-5]-') has_ar,
      bool_or(l.account_code ~ '^210[0-5]-') has_ap,
      bool_or(l.account_code like '4%') has_rev
    from journal_entries e join journal_lines l on l.entry_id = e.id
    where e.entry_date between p_from and p_to and coalesce(e.source_type, '') <> 'gb_sales'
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

create or replace function public.wh_sales_series(p_date date)
returns table(k text, entity text, bucket date, sales numeric)
language sql stable set search_path to 'public' as $function$
  with b as (
    select date_trunc('month', p_date)::date m0,
      (date_trunc('month', p_date) - interval '1 month')::date pm0,
      case when p_date = (date_trunc('month', p_date) + interval '1 month - 1 day')::date then date_trunc('month', p_date)::date - 1
        else least((date_trunc('month', p_date) - interval '1 month')::date + (extract(day from p_date)::int - 1), date_trunc('month', p_date)::date - 1) end p1
  ), day as (
    select v.entity, v.entry_date d, sum(v.s) s from (
      select e.entity, e.entry_date,
        coalesce(sum(l.credit - l.debit) filter (where l.account_code like '4%' or (l.account_code like '2200%' and coalesce(e.source_type, '') <> 'vat_payment')), 0)
        - case when bool_or(l.account_code like '4%') and coalesce(e.source_type, '') <> 'gb_sales'
            then coalesce(sum(l.debit - l.credit) filter (where l.account_code ~ '^114[0-5]-'), 0) else 0 end s
      from journal_entries e join journal_lines l on l.entry_id = e.id
      where e.entry_date between ((select m0 from b) - interval '11 months')::date and p_date
      group by e.id, e.entity, e.entry_date
      having bool_or(l.account_code like '4%' or l.account_code like '2200%')
    ) v group by v.entity, v.entry_date
  )
  select 'd', entity, d, round(s, 2) from day where d > p_date - 14
  union all select 'm', entity, date_trunc('month', d)::date, round(sum(s), 2) from day group by 2, 3 having sum(s) <> 0
  union all select 'p', entity, (select pm0 from b), round(sum(s), 2) from day, b where d between b.pm0 and b.p1 group by 2
$function$;

