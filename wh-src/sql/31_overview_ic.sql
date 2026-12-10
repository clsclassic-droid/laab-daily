-- 11 ธ.ค. 2569 บอสหนึ่ง "โอเค" 02:10: ภาพรวมทุกกิจการ ช่องติ๊ก "ตัดยอดระหว่างร้านออก"
-- ยอดระหว่างร้านของแต่ละกิจการในช่วงวันที่ (อ่านอย่างเดียว)
--   ic_sales = ยอดขาย (4xxx + VAT ขาย 2200) ในใบที่มีลูกหนี้ระหว่างกิจการ 1140–1145
--   ic_cost  = ต้นทุน/ค่าใช้จ่าย (5xxx/6xxx) ในใบที่มีเจ้าหนี้ระหว่างกิจการ 2100–2105 (ของที่รับมาจากร้านในเครือ)
--              ลบ ต้นทุนที่ลดลงในใบที่มีลูกหนี้ระหว่างกิจการแต่ไม่มียอดขาย (ให้ร้านอื่นยืมของราคาทุน)
create or replace function public.wh_overview_ic(p_from date, p_to date)
returns table(entity text, ic_sales numeric, ic_cost numeric)
language sql stable set search_path to 'public' as $$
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
    round(coalesce(sum(l.credit - l.debit) filter (where x.has_ar and (l.account_code like '4%' or l.account_code like '2200%')), 0), 2),
    round(coalesce(sum(l.debit - l.credit) filter (where x.has_ap and (l.account_code like '5%' or l.account_code like '6%')), 0)
        - coalesce(sum(l.credit - l.debit) filter (where x.has_ar and not x.has_rev and (l.account_code like '5%' or l.account_code like '6%')), 0), 2)
  from ent x join journal_lines l on l.entry_id = x.id
  group by x.entity order by x.entity
$$;
grant execute on function public.wh_overview_ic(date, date) to authenticated;
