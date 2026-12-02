-- 2 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 13:06: ราคาครั้งก่อนไม่ขึ้นเมื่อบิลวันเดียวกับรายการซื้อก่อนหน้า
--   เดิม `purchase_date < p_date` ตัดรายการวันเดียวกันออก → ใช้ `<=` ให้นับรวมวันนั้นด้วย
--   ดึงจากทุกร้าน (ไม่แยกตาม for_loc) เหมือนเดิม
create or replace function inv_last_prices(p_date date)
returns table(item_id uuid, purchase_date date, unit_price numeric, qty numeric)
language sql stable security invoker set search_path = public as $$
  select distinct on (p.item_id) p.item_id, p.purchase_date, p.unit_price, p.qty
  from inv_purchases p where p.purchase_date <= p_date
  order by p.item_id, p.purchase_date desc, p.created_at desc
$$;
grant execute on function inv_last_prices(date) to authenticated;
