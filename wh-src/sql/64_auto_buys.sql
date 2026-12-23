-- 64: ลงรายจ่ายประจำให้อัตโนมัติ (ค่าเก็บขยะ ร้านก๋วยเตี๋ยว รายวัน/รายเดือน)
create table public.auto_buys (
  item_id uuid primary key references public.inv_items(id) on delete cascade,
  freq text not null check (freq in ('daily','month_end')),
  amount numeric not null check (amount > 0),   -- ใช้เมื่อยังไม่เคยมียอดเก่า
  start_date date not null,
  is_active boolean not null default true,
  last_date date                                 -- วันล่าสุดที่จัดการแล้ว (ลบรายการแล้วไม่ลงซ้ำ)
);
alter table public.auto_buys enable row level security;
create policy "authenticated read" on public.auto_buys for select to authenticated using (true);  -- ให้ปุ่มสำรองข้อมูลอ่านได้

create function public.auto_buys_run(p_date date default (now() at time zone 'Asia/Bangkok')::date)
returns int language plpgsql security definer set search_path to 'public' as $fn$
declare r record; amt numeric; n int := 0;
begin
  for r in
    select a.*, i.def_for_loc loc, i.def_paid_from pf, i.def_paid_entity pe, l.entity ent
      from auto_buys a join inv_items i on i.id = a.item_id and i.is_active
      join inv_locations l on l.code = i.def_for_loc
     where a.is_active and p_date >= a.start_date and (a.last_date is null or a.last_date < p_date)
       and (a.freq = 'daily' or p_date = (date_trunc('month', p_date) + interval '1 month - 1 day')::date)
     for update of a
  loop
    begin
      if not exists (select 1 from inv_purchases where item_id = r.item_id and purchase_date = p_date) then
        select unit_price into amt from inv_purchases
         where item_id = r.item_id and purchase_date < p_date and unit_price > 0
         order by purchase_date desc, created_at desc limit 1;
        amt := coalesce(amt, r.amount);
        insert into inv_purchases(purchase_date, item_id, qty, unit_price, amount, has_tax_invoice, for_loc, paid_from, paid_entity, note)
        values (p_date, r.item_id, 1, amt, amt, false, r.loc, r.pf, r.pe, 'ระบบลงให้');
        n := n + 1;
      end if;
      update auto_buys set last_date = p_date where item_id = r.item_id;
    exception when others then
      raise warning 'auto_buys % %: %', r.item_id, p_date, sqlerrm;  -- เช่น วันล็อกแล้ว: ข้าม ไม่ให้รายการอื่นล้ม
    end;
  end loop;
  return n;
end $fn$;
revoke all on function public.auto_buys_run(date) from public, anon, authenticated;

insert into public.auto_buys(item_id, freq, amount, start_date)
select id, case name when 'ค่าเก็บขยะ ร้านก๋วยเตี๋ยว' then 'daily' else 'month_end' end,
       case name when 'ค่าเก็บขยะ ร้านก๋วยเตี๋ยว' then 20 else 50 end, '2026-12-23'
  from public.inv_items where name in ('ค่าเก็บขยะ ร้านก๋วยเตี๋ยว', 'ค่าเก็บขยะรายเดือน ร้านก๋วยเตี๋ยว');

-- 16:00 เวลาไทย = 09:00 UTC
select cron.schedule('auto-buys-daily', '0 9 * * *', 'select public.auto_buys_run()');
