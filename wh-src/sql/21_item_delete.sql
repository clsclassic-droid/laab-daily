-- wh_22_item_delete — ลบสินค้าได้ถ้าไม่มีข้อมูลค้าง (4 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:50)
-- inv_item_usage(item) → ข้อมูลที่ยังอ้างสินค้านี้ แยกตามชนิด/วัน (d null = ไม่มีวันที่ เช่น ตั้งเป็นสินค้าขายซัน/เกด)
-- inv_item_delete(item) → ตรวจซ้ำในฐานข้อมูล ถ้ามีข้อมูลค้าง raise error · ไม่มี → ลบ

create or replace function public.inv_item_usage(p_item uuid)
returns table(kind text, d date, n int)
language sql stable security definer set search_path to 'public' as $$
  select 'ซื้อของ', purchase_date, count(*)::int from inv_purchases where item_id = p_item group by 2
  union all
  select case m.kind when 'waste' then 'ของเสีย' when 'draw' then 'ย้าย/เบิก' when 'produce' then 'ผลิต' else 'ย้ายของ' end, move_date, count(*)::int
    from inv_moves m where item_id = p_item group by 1, 2
  union all
  select 'นับสต๊อก', count_date, count(*)::int from inv_counts where item_id = p_item group by 2
  union all
  select 'สินค้าขาย' || coalesce(' ' || ic_ent_name(entity), ''), null::date, count(*)::int from inv_sale_items where item_id = p_item group by entity
  order by 2 desc nulls first, 1
$$;

create or replace function public.inv_item_delete(p_item uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare msg text;
begin
  -- สิทธิ์: execute ให้เฉพาะ authenticated (revoke public/anon) · เดิมเช็ก auth.uid() แต่ทดสอบไม่ได้ → ตัดออก (wh_22b)
  select string_agg(kind || coalesce(' ' || to_char(d, 'DD/MM/YYYY'), ''), ', ') into msg
    from (select * from inv_item_usage(p_item) limit 10) u;
  if msg is not null then raise exception 'ลบไม่ได้ — ยังมีข้อมูลอยู่: %', msg; end if;
  delete from inv_items where id = p_item;
end $$;

revoke all on function public.inv_item_delete(uuid) from public, anon;
grant execute on function public.inv_item_delete(uuid) to authenticated;
revoke all on function public.inv_item_usage(uuid) from public, anon;
grant execute on function public.inv_item_usage(uuid) to authenticated;
