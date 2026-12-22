-- 58) กราฟหน้าภาพรวม + แก้ยอดขายในเครือ (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 10:12)
--   ก) wh_overview_ic: ic_sales = ยอดที่ตั้งลูกหนี้ร้านในเครือ (114x) ของใบที่มีรายได้ — เดิมนับทั้งใบ
--      → ใบขายซันที่มีทั้งขายลูกค้าและให้ร้านในเครือในใบเดียว ถูกนับเป็นในเครือทั้งใบ · ใบอื่นยอดเท่าเดิม
--   ข) wh_sales_series(p_date): ยอดขายรวม VAT ไม่นับขายในเครือ · k = 'd' 14 วันถึง p_date · 'm' 12 เดือน (เดือนสุดท้ายถึง p_date)
--      · 'p' เดือนก่อนถึงวันที่เดียวกัน (p_date เป็นวันสิ้นเดือน = เดือนก่อนทั้งเดือน)
--   ค) wh_buy_cats: ซื้อของตามหมวด ไม่รวมเอาจากร้านอื่น (ic) และของบ้าน (home)
create or replace function public.wh_overview_ic(p_from date, p_to date)
returns table(entity text, ic_sales numeric, ic_cost numeric)
language sql stable set search_path to 'public' as $function$
  with ent as (
    select e.id, e.entity,
      bool_or(l.account_code ~ '^114[0-5]-') has_ar,
      bool_or(l.account_code ~ '^210[0-5]-') has_ap,
      bool_or(l.account_code like '4%') has_rev
    from journal_entries e join journal_lines l on l.entry_id = e.id
    where e.entry_date between p_from and p_to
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
        - case when bool_or(l.account_code like '4%') then coalesce(sum(l.debit - l.credit) filter (where l.account_code ~ '^114[0-5]-'), 0) else 0 end s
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

create or replace function public.wh_buy_cats(p_from date, p_to date)
returns table(category text, amount numeric, n bigint)
language sql stable set search_path to 'public' as $function$
  select coalesce(nullif(i.category, ''), 'ไม่มีหมวด'), round(sum(p.amount), 2), count(*)
  from inv_purchases p left join inv_items i on i.id = p.item_id
  where p.purchase_date between p_from and p_to and coalesce(p.paid_from, '') <> 'ic' and coalesce(p.for_loc, '') <> 'home'
  group by 1 order by 2 desc
$function$;

revoke all on function public.wh_sales_series(date), public.wh_buy_cats(date, date) from public, anon;
grant execute on function public.wh_overview_ic(date, date), public.wh_sales_series(date), public.wh_buy_cats(date, date) to authenticated;
