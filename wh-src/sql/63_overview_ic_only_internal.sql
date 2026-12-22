-- 63 (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 18:19): ภาพรวม "ตัดยอดระหว่างร้านออก" ตัดเฉพาะของที่ร้านเราซื้อขายกันเอง
--   ไม่ตัด: ซื้อจากคนนอกที่ร้านอื่นจ่ายแทน (paid_from transfer/drawer) · received_from_ns (ก่อน 1 ธ.ค. ร้านก๋วยเตี๋ยวออกเงินค่าของให้ร้านลาบ)
--   ตรวจ: ธ.ค. 2569 เป็นต้นไป ยอดขายที่ตัดรวม = ต้นทุนที่ตัดรวม · ไม่แตะใบบัญชี
create or replace function public.wh_overview_ic(p_from date, p_to date) returns table(entity text, ic_sales numeric, ic_cost numeric)
language sql stable set search_path to 'public' as $function$
  with ent as (
    select e.id, e.entity,
      bool_or(l.account_code ~ '^114[0-5]-') has_ar,
      bool_or(l.account_code ~ '^210[0-5]-') has_ap,
      bool_or(l.account_code like '4%') has_rev
    from journal_entries e join journal_lines l on l.entry_id = e.id
    where e.entry_date between p_from and p_to
      and coalesce(e.source_type, '') not in ('gb_sales', 'monthly_expense', 'monthly_pay', 'received_from_ns')
      and not (coalesce(e.source_type, '') in ('wh_purchase', 'wh_pay')
               and exists (select 1 from inv_purchases p where p.id = e.source_id and p.paid_from in ('transfer', 'drawer')))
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
