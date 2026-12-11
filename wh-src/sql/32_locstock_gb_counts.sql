-- 32) สต๊อกทุกที่: ช่องซัน/เกด ใช้ยอดนับตอนปิดยอด (11 ธ.ค. 2569 บอสหนึ่ง "แก้เลย")
-- ปัญหาเดิม: นับจากการย้ายของอย่างเดียว ของที่ซัน/เกดขายไปไม่ใช่การย้าย → ยอดสะสมเพิ่มทุกวัน
--   (เช่น ลูกชิ้นเนื้อปิ้ง เกด 3,580 · โคขุนย่าง เกด 512 ทั้งที่นับตอนปิดยอด 10 ธ.ค. ได้ 0 / 77)
-- ใหม่: gbs/gbk = ยอดนับปิดยอดล่าสุด (inv_counts kind close, ≤ วันที่เลือก)
--        + ของเข้า/ออกหลังวันนับนั้น (ย้าย · เบิกจากคลังกลาง · ซื้อเข้าร้านตรง) — วันที่ยังไม่ปิดยอดยังไม่หักที่ขาย
--        ไม่เคยนับเลย = คิดแบบเดิม · ที่อื่น (คลังกลาง/โรงลูกชิ้น/ร้าน) คิดแบบเดิม
create or replace function public.inv_loc_stock(p_date date)
returns table(item_id uuid, location text, qty numeric)
language sql stable security invoker set search_path = public as $$
  with ev as (
    select p.item_id, 'main'::text as loc, p.qty, p.purchase_date as d, false as gb_only from inv_purchases p
      where p.for_loc = 'main' and p.purchase_date <= p_date
    union all
    -- ซื้อเข้าซัน/เกดตรง (คชจ.ของ ซัน/เกด) — นับเฉพาะหลังวันนับ
    select p.item_id, p.for_loc, p.qty, p.purchase_date, true from inv_purchases p
      where p.for_loc in ('gbs', 'gbk') and p.purchase_date <= p_date
    union all
    select m.item_id, m.to_loc, m.qty, m.move_date,
           (coalesce(m.from_loc, '') = 'main' and m.to_loc <> 'main') from inv_moves m
      where m.to_loc is not null and m.move_date <= p_date
        and (coalesce(m.from_loc, '') <> 'main' or m.to_loc = 'main' or m.to_loc in ('gbs', 'gbk'))   -- เบิกจากคลังกลางไปร้าน = ใช้แล้ว (ยกเว้นซัน/เกด หลังวันนับ)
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
  calc as (
    -- ที่ไม่ใช่ซัน/เกด หรือ ซัน/เกดที่ไม่เคยนับ: แบบเดิม
    select e.item_id, e.loc, e.qty from ev e
      where not e.gb_only
        and not exists (select 1 from gbc g where g.item_id = e.item_id and g.location = e.loc)
    union all
    -- ซัน/เกดที่นับแล้ว: ยอดนับ + ของเข้า/ออกหลังวันนับ
    select g.item_id, g.location, g.qty from gbc g
    union all
    select e.item_id, e.loc, e.qty from ev e
      join gbc g on g.item_id = e.item_id and g.location = e.loc and e.d > g.count_date
  )
  select c.item_id, c.loc, round(sum(c.qty), 3)
  from calc c group by c.item_id, c.loc
  having round(sum(c.qty), 3) <> 0
$$;
grant execute on function public.inv_loc_stock(date) to authenticated;
