-- 70 · แก้/กรอก "ได้กี่ไม้" ย้อนหลัง → ปรับยอด error (แถวปรับยอดนับ gb-count) ของวันนับถัดไป แทนการลงแถวหักคู่ (29 ธ.ค. 2569 บอสหนึ่ง "แก้เลย")
-- ทำที่ trigger ของ inv_moves → ทุกหน้าที่แก้ไม้เสียบได้ผลเหมือนกัน · นับวันเดียวกับบิล: บิลลงก่อนนับ = นับรวมแล้ว
create or replace function public.stick_count_absorb(p_item uuid, p_sale uuid, p_date date, p_delta numeric) returns void
language plpgsql security definer set search_path = public as $$
declare c record; a record; q numeric;
begin
  if coalesce(p_delta, 0) = 0 then return; end if;
  select k.* into c from inv_counts k where k.kind = 'spot' and k.location = 'factory' and k.item_id = p_item
      and (k.count_date > p_date or (k.count_date = p_date and k.created_at > (select s.created_at from ft_sales s where s.id = p_sale)))
    order by k.count_date limit 1;
  if not found then return; end if;
  select m.id, case when m.to_loc = 'factory' then m.qty else -m.qty end q into a from inv_moves m
    where m.source = 'gb-count' and m.kind = 'adjust' and m.item_id = p_item and m.move_date = c.count_date order by m.created_at desc limit 1;
  q := coalesce(a.q, 0) - p_delta;
  if q = 0 then delete from inv_moves where id = a.id; return; end if;
  if a.id is null then
    insert into inv_moves(move_date, kind, item_id, qty, from_loc, to_loc, source, note, created_at, created_by)
      values (c.count_date, 'adjust', p_item, abs(q), case when q < 0 then 'factory' end, case when q > 0 then 'factory' end, 'gb-count',
        'นับจริง ' || trim_scale(c.qty) || ' (ระบบ ' || trim_scale(c.qty - q) || ')', c.created_at, c.created_by);
  else
    update inv_moves set qty = abs(q), from_loc = case when q < 0 then 'factory' end, to_loc = case when q > 0 then 'factory' end,
      note = 'นับจริง ' || trim_scale(c.qty) || ' (ระบบ ' || trim_scale(c.qty - q) || ')' where id = a.id;
  end if;
end $$;

create or replace function public.stick_moves_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (old.qty, old.item_id, old.move_date, old.source, old.to_loc) is not distinct from (new.qty, new.item_id, new.move_date, new.source, new.to_loc) then return null; end if;
  if tg_op <> 'INSERT' and old.source = 'ft-skewer' and old.kind = 'produce' and old.to_loc = 'factory' then
    perform stick_count_absorb(old.item_id, old.ft_sale_id, old.move_date, -old.qty); end if;
  if tg_op <> 'DELETE' and new.source = 'ft-skewer' and new.kind = 'produce' and new.to_loc = 'factory' then
    perform stick_count_absorb(new.item_id, new.ft_sale_id, new.move_date, new.qty); end if;
  return null;
end $$;
drop trigger if exists inv_moves_stick on public.inv_moves;
create trigger inv_moves_stick after insert or update or delete on public.inv_moves for each row execute function public.stick_moves_trg();

-- หน้าเว็บรุ่นเก่าที่เปิดค้างอยู่ยังส่งแถวหักคู่มา → ไม่รับ (ไม่งั้นหักสองครั้ง)
create or replace function public.stick_no_twin() returns trigger language plpgsql set search_path = public as $$
begin return null; end $$;
drop trigger if exists inv_moves_0_no_twin on public.inv_moves;
create trigger inv_moves_0_no_twin before insert on public.inv_moves for each row when (new.source = 'ft-skewer-adj') execute function public.stick_no_twin();

-- ยกเลิกบิลเสียบ = เอาไม้ออก (ยอดนับปรับตาม) เก็บจำนวนไว้ คืนบิลแล้วไม้กลับมา
alter table public.ft_sales add column if not exists stick_backup jsonb;
create or replace function public.stick_void_trg() returns trigger language plpgsql security definer set search_path = public as $$
declare b jsonb;
begin
  if new.is_voided and not old.is_voided then
    select jsonb_agg(jsonb_build_object('item', item_id, 'qty', qty, 'date', move_date, 'note', note, 'by', created_by)) into b
      from inv_moves where ft_sale_id = new.id and source = 'ft-skewer' and kind = 'produce';
    if b is null then return null; end if;
    update ft_sales set stick_backup = b where id = new.id;
    delete from inv_moves where ft_sale_id = new.id and source = 'ft-skewer' and kind = 'produce';
  elsif old.is_voided and not new.is_voided and new.stick_backup is not null then
    insert into inv_moves(move_date, kind, item_id, qty, from_loc, to_loc, source, ft_sale_id, note, created_by)
      select (x->>'date')::date, 'produce', (x->>'item')::uuid, (x->>'qty')::numeric, null, 'factory', 'ft-skewer', new.id, x->>'note', (x->>'by')::uuid
      from jsonb_array_elements(new.stick_backup) x;
    update ft_sales set stick_backup = null where id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists ft_stick_void on public.ft_sales;
create trigger ft_stick_void after update of is_voided on public.ft_sales for each row execute function public.stick_void_trg();

revoke all on function public.stick_count_absorb(uuid, uuid, date, numeric), public.stick_moves_trg(), public.stick_no_twin(), public.stick_void_trg() from public, anon, authenticated;

-- ย้ายแถวหักคู่เดิม (บิล 7 ธ.ค.) เข้าแถว error ของวันนับ
do $$
declare r record;
begin
  for r in select m.id, m.item_id, m.ft_sale_id, case when m.from_loc = 'factory' then m.qty else -m.qty end d, s.sale_date
           from inv_moves m join ft_sales s on s.id = m.ft_sale_id where m.source = 'ft-skewer-adj' loop
    delete from inv_moves where id = r.id;
    perform stick_count_absorb(r.item_id, r.ft_sale_id, r.sale_date, r.d);
  end loop;
end $$;
