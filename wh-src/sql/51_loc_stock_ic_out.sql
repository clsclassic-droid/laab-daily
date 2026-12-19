-- 51 (19 ธ.ค. 2569 บอสหนึ่ง "ก" แก้เลย): ย้ายจากร้านอื่นที่หน้าสต๊อก (inv_purchases paid_from = 'ic')
-- inv_loc_stock: หักของออกจากร้านที่ให้ด้วย เมื่อร้านที่ให้เป็น ซัน/เกด (โรงลูกชิ้น: ของที่เบิกจากคลังกลางถือว่าใช้หมดแล้ว ไม่หัก — ไม่งั้นติดลบ)
-- (ร้านลาบ/ก๋วยเตี๋ยวหักอยู่แล้วใน shop_flow · ซัน/เกดนับเฉพาะหลังยอดนับปิดร้านล่าสุดแบบ gb_only เหมือนของเข้า)
CREATE OR REPLACE FUNCTION public.inv_loc_stock(p_date date)
 RETURNS TABLE(item_id uuid, location text, qty numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with ev as (
    select p.item_id, 'main'::text as loc, p.qty, p.purchase_date as d, false as gb_only from inv_purchases p
      where p.for_loc = 'main' and p.purchase_date <= p_date
    union all
    select p.item_id, p.for_loc, p.qty, p.purchase_date, true from inv_purchases p
      where p.for_loc in ('gbs', 'gbk') and p.purchase_date <= p_date
    union all
    select p.item_id, l.code, -p.qty, p.purchase_date, true from inv_purchases p
      join inv_locations l on l.entity = p.paid_entity and l.code in ('gbs', 'gbk')
      where p.paid_from = 'ic' and p.purchase_date <= p_date and p.for_loc <> l.code
    union all
    select m.item_id, m.to_loc, m.qty, m.move_date,
           (coalesce(m.from_loc, '') = 'main' and m.to_loc <> 'main') from inv_moves m
      where m.to_loc is not null and m.move_date <= p_date
        and (coalesce(m.from_loc, '') <> 'main' or m.to_loc = 'main' or m.to_loc in ('gbs', 'gbk'))
    union all
    select m.item_id, m.from_loc, -m.qty, m.move_date, false from inv_moves m
      where m.from_loc is not null and m.move_date <= p_date
  ),
  gbc as (
    select distinct on (c.item_id, c.location) c.item_id, c.location, c.count_date, c.qty
    from inv_counts c
    where c.location in ('gbs', 'gbk') and c.kind = 'close' and c.count_date <= p_date
    order by c.item_id, c.location, c.count_date desc
  ),
  shc as (
    select distinct on (c.item_id, c.location) c.item_id, c.location, c.count_date, c.qty
    from shop_counts c where c.count_date <= p_date
    order by c.item_id, c.location, c.count_date desc
  ),
  calc as (
    select e.item_id, e.loc, e.qty from ev e
      where not e.gb_only
        and not exists (select 1 from gbc g where g.item_id = e.item_id and g.location = e.loc)
        and not exists (select 1 from shc s where s.item_id = e.item_id and s.location = e.loc)
    union all
    select g.item_id, g.location, g.qty from gbc g
    union all
    select e.item_id, e.loc, e.qty from ev e
      join gbc g on g.item_id = e.item_id and g.location = e.loc and e.d > g.count_date
    union all
    select s.item_id, s.location, s.qty from shc s
    union all
    select s.item_id, s.location, f.qty from shc s
      cross join lateral shop_flow(s.location, s.count_date, p_date) f where f.item_id = s.item_id
  )
  select c.item_id, c.loc, round(sum(c.qty), 3)
  from calc c group by c.item_id, c.loc
  having round(sum(c.qty), 3) <> 0
$function$;
