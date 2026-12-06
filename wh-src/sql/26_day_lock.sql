-- 6 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 23:32): ล็อกวันร้านลาบ/ก๋วยเตี๋ยว — ล็อกเองตอนกรอก "นับเงินได้จริง" ในหน้าร้าน · ปลดล็อกที่หน้าร้าน
--   cash_counts.is_closed = "ลงบัญชีแล้ว" (ตั้งเองทุกครั้งที่ลงบัญชีอัตโนมัติ) · is_locked = ล็อกวัน (คนละเรื่อง)
--   ล็อกแล้วฐานข้อมูลกันหน้าอื่นที่ลงบัญชีร้านนั้นวันนั้น:
--     คลังกลาง ซื้อของ (คชจ.ของ = ร้านนั้น / จ่ายด้วยเงินร้านนั้น / เอาของจากร้านนั้น) · เบิก/คืน/ย้ายของ ไป-กลับร้านนั้น (คลังกลาง, ลูกชิ้นปิ้ง)
--     โรงลูกชิ้น บิลส่งร้านก๋วยเตี๋ยว / ส.1 (ft_gb_lock_check)
--   ข้อความ error บอกร้าน วัน และให้ไปปลดล็อกที่หน้าร้าน
alter table public.cash_counts add column if not exists is_locked boolean not null default false;
comment on column public.cash_counts.is_locked is 'ล็อกวัน (นับลิ้นชักแล้ว) — แก้ข้อมูลร้านนี้วันนี้ไม่ได้ทุกหน้า จนกว่าจะปลดล็อกที่หน้าร้าน (6 ธ.ค. 2569)';

create or replace function public.th_date_short(p date) returns text language sql immutable as $$
  select extract(day from p)::int || ' ' ||
         (array['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'])[extract(month from p)::int] || ' ' ||
         (extract(year from p)::int + 543)
$$;

create or replace function public.shop_lock_check(p_ent text, p_date date) returns void
language plpgsql stable security definer set search_path = public as $$
declare nm text;
begin
  if p_ent is null or p_date is null or p_ent not in ('LS', 'NS') then return; end if;
  if exists (select 1 from cash_counts where entity = p_ent and count_date = p_date and is_locked) then
    nm := case p_ent when 'LS' then 'ร้านลาบ' else 'ร้านก๋วยเตี๋ยว' end;
    raise exception '% ล็อกวันที่ % แล้ว (นับลิ้นชักแล้ว) — ไปหน้า% กด "ปลดล็อก" ก่อน แล้วค่อยบันทึกใหม่', nm, th_date_short(p_date), nm;
  end if;
end $$;
grant execute on function public.shop_lock_check(text, date) to authenticated;

-- ซื้อของ: ร้านที่ได้ของ + ร้านที่จ่ายเงิน/ให้ของ (ไม่ใช่กองกลาง)
create or replace function public.inv_purchase_lock_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.purchase_date, new.for_loc, new.paid_from, new.paid_entity, new.item_id, new.qty, new.amount,
                           new.vat_amount, new.vat_entity, new.has_tax_invoice)
       is not distinct from (old.purchase_date, old.for_loc, old.paid_from, old.paid_entity, old.item_id, old.qty, old.amount,
                             old.vat_amount, old.vat_entity, old.has_tax_invoice) then
    return new; end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform shop_lock_check((select entity from inv_locations where code = old.for_loc), old.purchase_date);
    if old.paid_from <> 'pool' then perform shop_lock_check(old.paid_entity, old.purchase_date); end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform shop_lock_check((select entity from inv_locations where code = new.for_loc), new.purchase_date);
    if new.paid_from <> 'pool' then perform shop_lock_check(new.paid_entity, new.purchase_date); end if;
    return new;
  end if;
  return old;
end $$;
drop trigger if exists inv_purchases_lock on public.inv_purchases;
create trigger inv_purchases_lock before insert or update or delete on public.inv_purchases
  for each row execute function inv_purchase_lock_guard();

-- ย้ายของ: ต้นทาง + ปลายทาง
create or replace function public.inv_move_lock_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.move_date, new.from_loc, new.to_loc, new.item_id, new.qty, new.unit_cost, new.unit_vat)
       is not distinct from (old.move_date, old.from_loc, old.to_loc, old.item_id, old.qty, old.unit_cost, old.unit_vat) then
    return new; end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform shop_lock_check((select entity from inv_locations where code = old.from_loc), old.move_date);
    perform shop_lock_check((select entity from inv_locations where code = old.to_loc), old.move_date);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform shop_lock_check((select entity from inv_locations where code = new.from_loc), new.move_date);
    perform shop_lock_check((select entity from inv_locations where code = new.to_loc), new.move_date);
    return new;
  end if;
  return old;
end $$;
drop trigger if exists inv_moves_lock on public.inv_moves;
create trigger inv_moves_lock before insert or update or delete on public.inv_moves
  for each row execute function inv_move_lock_guard();

-- โรงลูกชิ้น: ลูกค้าร้านในเครือ ซัน/เกด = ปิดยอด (เดิม) · ร้านก๋วยเตี๋ยว/ร้านลาบ = ล็อกวัน
create or replace function public.ft_gb_lock_check(p_cust uuid, p_date date) returns void
language plpgsql stable set search_path = public as $$
declare v_ent text; v_name text;
begin
  select internal_entity, name into v_ent, v_name from ft_customers where id=p_cust;
  if v_ent in ('GBS','GBK') and exists(select 1 from cash_counts where entity=v_ent and count_date=p_date and is_closed) then
    raise exception '% ปิดยอดวันที่ % แล้ว — ไปหน้าลูกชิ้นปิ้ง กด "เปิดแก้ไขวันนี้" ก่อน แล้วค่อยแก้บิลนี้', v_name, th_date_short(p_date);
  end if;
  perform shop_lock_check(v_ent, p_date);
end $$;
