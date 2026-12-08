-- 8 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 18:08): ค่าแรงโรงลูกชิ้นย้ายมากรอกที่ตารางค่าแรงหน้าคลังกลาง
--   เลิกใช้ระบบค่าแรงหน้า FT (ft_employees / ft_attendance / ft_labor_payments — ข้อมูลเก่าเก็บไว้ ไม่ลบ)
--   พนักงานโรงลูกชิ้น 4 คน → employees entity FT (รายวัน) · เริ่มนับ 1 ธ.ค. 2569 · ยอดยกมา 0 ทุกคน
--   ลงบัญชีอัตโนมัติที่ฐานข้อมูล (โรงลูกชิ้นไม่มีหน้าปิดยอดรายวัน) — แบบเดียวกับซัน/เกด:
--     W  ค่าแรงวันนั้น Dr 6010-FT / Cr 1010-FT (จ่ายสด) · Cr 2020-FT (ฝากไว้) · Cr 1032-FT (หักเบิก)
--     X  มารับเงินที่ฝาก Dr 2020-FT / Cr 1010-FT
--     Y  เบิกล่วงหน้า   Dr 1032-FT / Cr 1010-FT

insert into public.employees (entity, name, pay_type, rate, is_active, note)
select 'FT', e.name, 'daily',
       (select r.amount from public.ft_employee_rates r where r.employee_id = e.id order by r.effective_date desc limit 1),
       e.is_active, 'ย้ายจากหน้า FT 8 ธ.ค. 2569 (เริ่มนับ 1 ธ.ค. ยอดยกมา 0)'
from public.ft_employees e
where not exists (select 1 from public.employees x where x.entity = 'FT' and x.name = e.name);

alter table public.journal_entries drop constraint journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check check (source_type = any (array[
  'sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other',
  'staff_advance','payroll','monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw',
  'gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff','cash_out','vat_accrual','vat_payment',
  'gb_wage','gb_wage_pay','wage_deferred','wage_payout','ft_wage','ft_wage_pay']));

create or replace function public.ft_post_wage_day(p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_tot numeric; v_def numeric; v_ded numeric; v_paid numeric; v_out numeric; v_adv numeric;
  v_y text; v_id uuid;
begin
  delete from journal_entries where entity = 'FT' and entry_date = p_date and source_type in ('ft_wage','ft_wage_pay');
  if p_date < date '2026-12-01' then return; end if;
  v_y := lpad(((extract(year from p_date)::int + 543) % 100)::text, 2, '0') || to_char(p_date, 'MMDD');
  select coalesce(sum(amount),0), coalesce(sum(case when deferred then amount else 0 end),0),
         coalesce(sum(case when deferred then 0 else least(advance_deducted, amount) end),0)
    into v_tot, v_def, v_ded from staff_attendance where entity = 'FT' and work_date = p_date;
  v_paid := v_tot - v_def - v_ded;
  select coalesce(sum(amount),0) into v_out from staff_wage_payments where entity = 'FT' and pay_date = p_date;
  select coalesce(sum(amount),0) into v_adv from staff_advances where entity = 'FT' and advance_date = p_date;
  if v_tot > 0 then
    insert into journal_entries (entity, entry_date, voucher_no, description, source_type)
      values ('FT', p_date, 'FT-' || v_y || '-W', 'ค่าแรงโรงลูกชิ้น (ตารางค่าแรง)', 'ft_wage') returning id into v_id;
    insert into journal_lines (entry_id, account_code, debit, credit, memo) values (v_id, '6010-FT', v_tot, 0, null);
    if v_paid > 0 then insert into journal_lines (entry_id, account_code, debit, credit, memo) values (v_id, '1010-FT', 0, v_paid, 'จ่ายสด'); end if;
    if v_def > 0 then insert into journal_lines (entry_id, account_code, debit, credit, memo) values (v_id, '2020-FT', 0, v_def, 'ฝากไว้'); end if;
    if v_ded > 0 then insert into journal_lines (entry_id, account_code, debit, credit, memo) values (v_id, '1032-FT', 0, v_ded, 'หักคืนเงินเบิก'); end if;
  end if;
  if v_out > 0 then
    insert into journal_entries (entity, entry_date, voucher_no, description, source_type)
      values ('FT', p_date, 'FT-' || v_y || '-X', 'จ่ายค่าแรงที่ฝากไว้ โรงลูกชิ้น', 'ft_wage_pay') returning id into v_id;
    insert into journal_lines (entry_id, account_code, debit, credit) values (v_id, '2020-FT', v_out, 0), (v_id, '1010-FT', 0, v_out);
  end if;
  if v_adv > 0 then
    insert into journal_entries (entity, entry_date, voucher_no, description, source_type)
      values ('FT', p_date, 'FT-' || v_y || '-Y', 'เบิกค่าแรงล่วงหน้า โรงลูกชิ้น', 'ft_wage_pay') returning id into v_id;
    insert into journal_lines (entry_id, account_code, debit, credit) values (v_id, '1032-FT', v_adv, 0), (v_id, '1010-FT', 0, v_adv);
  end if;
end $$;

create or replace function public.ft_wage_trg() returns trigger language plpgsql security definer set search_path = public as $$
declare col text := case tg_table_name when 'staff_attendance' then 'work_date' when 'staff_wage_payments' then 'pay_date' else 'advance_date' end;
  d_new date; d_old date;
begin
  if tg_op <> 'DELETE' and new.entity = 'FT' then execute format('select ($1).%I', col) using new into d_new; perform ft_post_wage_day(d_new); end if;
  if tg_op <> 'INSERT' and old.entity = 'FT' then execute format('select ($1).%I', col) using old into d_old;
    if d_old is distinct from d_new then perform ft_post_wage_day(d_old); end if; end if;
  return null;
end $$;

drop trigger if exists ft_wage_post on public.staff_attendance;
drop trigger if exists ft_wage_post on public.staff_wage_payments;
drop trigger if exists ft_wage_post on public.staff_advances;
create trigger ft_wage_post after insert or update or delete on public.staff_attendance for each row execute function public.ft_wage_trg();
create trigger ft_wage_post after insert or update or delete on public.staff_wage_payments for each row execute function public.ft_wage_trg();
create trigger ft_wage_post after insert or update or delete on public.staff_advances for each row execute function public.ft_wage_trg();
