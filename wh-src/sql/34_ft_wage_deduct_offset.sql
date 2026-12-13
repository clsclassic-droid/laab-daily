-- 13 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": การ์ดค่าแรงโรงลูกชิ้นแบบใหม่
-- 1) staff_attendance.deduct_amount (หัก — ลดค่าแรงวันนั้น) + note (หมายเหตุ)
--    amount = ค่าแรง + พิเศษ − หัก (ยอดสุทธิของวัน ลง 6010-FT ตามเดิม)
-- 2) is_offset: คู่รายการ "หักลบยอดฝากกับค้างเบิก" (wage_payment +X และ advance −X) ไม่ใช่เงินสด
--    ลงบัญชีใบ FT-YYMMDD-Z  Dr 2020-FT / Cr 1032-FT
alter table public.staff_attendance add column if not exists deduct_amount numeric not null default 0;
alter table public.staff_attendance add column if not exists note text;
alter table public.staff_wage_payments add column if not exists is_offset boolean not null default false;
alter table public.staff_advances add column if not exists is_offset boolean not null default false;

CREATE OR REPLACE FUNCTION public.ft_post_wage_day(p_date date)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  v_tot numeric; v_def numeric; v_ded numeric; v_paid numeric; v_out numeric; v_adv numeric; v_off numeric;
  v_y text; v_id uuid;
begin
  delete from journal_entries where entity = 'FT' and entry_date = p_date and source_type in ('ft_wage','ft_wage_pay');
  if p_date < date '2026-12-01' then return; end if;
  v_y := lpad(((extract(year from p_date)::int + 543) % 100)::text, 2, '0') || to_char(p_date, 'MMDD');
  select coalesce(sum(amount),0), coalesce(sum(case when deferred then amount else 0 end),0),
         coalesce(sum(case when deferred then 0 else least(advance_deducted, amount) end),0)
    into v_tot, v_def, v_ded from staff_attendance where entity = 'FT' and work_date = p_date;
  v_paid := v_tot - v_def - v_ded;
  select coalesce(sum(amount),0) into v_out from staff_wage_payments where entity = 'FT' and pay_date = p_date and not is_offset;
  select coalesce(sum(amount),0) into v_adv from staff_advances where entity = 'FT' and advance_date = p_date and not is_offset;
  select coalesce(sum(amount),0) into v_off from staff_wage_payments where entity = 'FT' and pay_date = p_date and is_offset;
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
  if v_off > 0 then
    insert into journal_entries (entity, entry_date, voucher_no, description, source_type)
      values ('FT', p_date, 'FT-' || v_y || '-Z', 'หักลบค่าแรงที่ฝากกับเงินเบิก โรงลูกชิ้น', 'ft_wage_pay') returning id into v_id;
    insert into journal_lines (entry_id, account_code, debit, credit) values (v_id, '2020-FT', v_off, 0), (v_id, '1032-FT', 0, v_off);
  end if;
end $function$;

-- 3) หักลบยอดเก่า: พนักงาน FT ที่มีทั้งยอดฝากและค้างเบิก (ณ 13 ธ.ค. 2569) → คู่รายการ is_offset ลงวันที่ 13 ธ.ค.
with e as (select id from employees where entity='FT'),
dep as (select e.id,
   coalesce((select sum(amount) from staff_attendance a where a.entity='FT' and a.employee_id=e.id and a.deferred and a.work_date<='2026-12-13'),0)
 - coalesce((select sum(amount) from staff_wage_payments p where p.entity='FT' and p.employee_id=e.id and p.pay_date<='2026-12-13'),0) d,
   coalesce((select sum(amount) from staff_advances v where v.entity='FT' and v.employee_id=e.id and v.advance_date<='2026-12-13'),0)
 - coalesce((select sum(advance_deducted) from staff_attendance a where a.entity='FT' and a.employee_id=e.id and a.work_date<='2026-12-13'),0) v
 from e),
o as (select id, round(least(d,v),2) x from dep where d>0.004 and v>0.004),
ip as (insert into staff_wage_payments(entity,pay_date,employee_id,amount,note,is_offset) select 'FT','2026-12-13',id,x,'หักลบยอดฝากกับค้างเบิก (ยอดเก่า)',true from o returning 1)
insert into staff_advances(entity,advance_date,employee_id,amount,payment_method,note,is_offset) select 'FT','2026-12-13',id,-x,'cash','หักลบยอดฝากกับค้างเบิก (ยอดเก่า)',true from o;
