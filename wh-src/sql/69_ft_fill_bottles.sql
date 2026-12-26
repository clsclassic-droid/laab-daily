-- 69 · กรอกน้ำจิ้มลงขวด แบบเดียวกับเสียบลูกชิ้นปิ้ง (27 ธ.ค. 2569 บอสหนึ่ง "ก แก้เลย")
-- บิลลูกค้า "กรอกน้ำจิ้ม" (0 บาท) ตัดถุงน้ำจิ้ม · ช่อง "ได้กี่ขวด" = ft_sales.fill_bottles เป็นตัวจริงตัวเดียว
-- ft_fill_sync สร้างใหม่ทุกครั้งที่บิลเปลี่ยน: ผลิตน้ำจิ้ม (ขวด30) + เบิกขวดเปล่าจากคลังกลางเป็นต้นทุนโรงงาน (5030-FT)
-- ขวดเปล่าไม่พอ → ตัดเท่าที่มี หน้าเว็บบอกจำนวนที่ขาด
alter table public.ft_sales add column if not exists fill_bottles numeric check (fill_bottles is null or fill_bottles >= 0);

update public.ft_customers set name = 'กรอกน้ำจิ้ม', free_of_charge = true, note = 'กรอกน้ำจิ้มถุงลงขวด (0 บาท)'
  where id = 'a5eb9b9f-3202-4fd6-8689-d962cd6148b2';

create or replace function public.ft_fill_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('ft.fill_sync', true), '') <> '1' and (
       (tg_op <> 'INSERT' and old.legacy_id like 'fill-%') or (tg_op <> 'DELETE' and new.legacy_id like 'fill-%')) then
    raise exception 'แถวนี้มาจากบิลกรอกน้ำจิ้ม แก้จำนวนขวดที่บิลในหน้าขาย';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists ft_fill_guard on public.ft_production;
create trigger ft_fill_guard before insert or update or delete on public.ft_production for each row execute function public.ft_fill_guard();

create or replace function public.ft_fill_sync(p_sale uuid) returns void language plpgsql security definer set search_path = public as $$
declare s record; v_have numeric; v_use numeric;
  c_cust constant uuid := 'a5eb9b9f-3202-4fd6-8689-d962cd6148b2';   -- ลูกค้า กรอกน้ำจิ้ม
  c_prod constant uuid := '6c9a9d9e-5e4b-4497-83c0-a6c7978ddf26';   -- น้ำจิ้ม (ขวด30)
  c_empty constant uuid := '87e55dcb-d0d6-47f6-a2a3-35e2f75eff7f';  -- ขวดน้ำจิ้ม 250 มล
begin
  perform set_config('ft.fill_sync', '1', true);
  delete from ft_production where legacy_id = 'fill-' || p_sale || '#1';
  delete from inv_moves where ft_sale_id = p_sale and source = 'ft-fill';
  select * into s from ft_sales where id = p_sale;
  if found and s.customer_id = c_cust and not s.is_voided and not s.is_history and coalesce(s.fill_bottles, 0) > 0 then
    insert into ft_production(prod_date, product_id, qty, batches, mode, note, is_history, legacy_id)
      values (s.sale_date, c_prod, s.fill_bottles, 0, 'piece', 'จากบิลกรอกน้ำจิ้ม', false, 'fill-' || p_sale || '#1');
    select b.qty into v_have from wh_main_bal(c_empty, null) b;
    v_use := least(greatest(coalesce(v_have, 0), 0), s.fill_bottles);
    if v_use > 0 then
      insert into inv_moves(move_date, kind, item_id, qty, from_loc, to_loc, source, ft_sale_id, note)
        values (s.sale_date, 'draw', c_empty, v_use, 'main', 'factory', 'ft-fill', p_sale, 'กรอกน้ำจิ้ม ' || trim_scale(s.fill_bottles) || ' ขวด');
    end if;
  end if;
  perform set_config('ft.fill_sync', '', true);
end $$;

create or replace function public.ft_fill_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.fill_bottles is not null then
      perform set_config('ft.fill_sync', '1', true);
      delete from ft_production where legacy_id = 'fill-' || old.id || '#1';
      delete from inv_moves where ft_sale_id = old.id and source = 'ft-fill';
      perform set_config('ft.fill_sync', '', true);
    end if;
    return old;
  end if;
  if new.fill_bottles is not null or old.fill_bottles is not null then perform ft_fill_sync(new.id); end if;
  return null;
end $$;
drop trigger if exists ft_fill_upd on public.ft_sales;
create trigger ft_fill_upd after update of sale_date, customer_id, is_voided, fill_bottles on public.ft_sales for each row execute function public.ft_fill_trg();
drop trigger if exists ft_fill_del on public.ft_sales;
create trigger ft_fill_del before delete on public.ft_sales for each row execute function public.ft_fill_trg();

-- หน้าเว็บเรียก: p_qty null = อ่านอย่างเดียว · คืน จำนวนขวดในบิล + ขวดเปล่าที่ตัดได้จริง
create or replace function public.ft_fill_bottles(p_id text, p_save boolean default false, p_qty numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if auth.uid() is null then raise exception 'กรุณาเข้าสู่ระบบก่อนบันทึก'; end if;
  select * into s from ft_sales where legacy_id = p_id or id::text = p_id limit 1;
  if not found then raise exception 'ยังไม่พบบิลนี้ในระบบ ลองโหลดหน้าใหม่'; end if;
  if p_save then
    if s.customer_id <> 'a5eb9b9f-3202-4fd6-8689-d962cd6148b2' or s.is_voided or s.is_history then raise exception 'ใส่จำนวนขวดได้เฉพาะบิลกรอกน้ำจิ้มที่ยังไม่ยกเลิก'; end if;
    if coalesce(p_qty, 0) < 0 or coalesce(p_qty, 0) <> trunc(coalesce(p_qty, 0)) then raise exception 'จำนวนขวดต้องเป็นจำนวนเต็มไม่ติดลบ'; end if;
    update ft_sales set fill_bottles = nullif(p_qty, 0), updated_at = now() where id = s.id;
  end if;
  return (select jsonb_build_object('bottles', coalesce(f.fill_bottles, 0),
      'empties', coalesce((select sum(m.qty) from inv_moves m where m.ft_sale_id = f.id and m.source = 'ft-fill'), 0),
      'production_id', 'fill-' || f.id) from ft_sales f where f.id = s.id);
end $$;

revoke all on function public.ft_fill_sync(uuid), public.ft_fill_trg(), public.ft_fill_guard() from public, anon, authenticated;
revoke all on function public.ft_fill_bottles(text, boolean, numeric) from public, anon;
grant execute on function public.ft_fill_bottles(text, boolean, numeric) to authenticated;
