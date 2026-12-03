-- 3 ธ.ค. 2569 — หน้ารายวัน: Grab โอนเข้าธนาคาร / ถอนเงินธนาคารเข้าลิ้นชัก
alter table public.cash_counts
  add column if not exists grab_in numeric(14,2) not null default 0,
  add column if not exists bank_withdraw numeric(14,2) not null default 0;

-- ยอดคงเหลือบัญชี ณ ก่อนวันที่กำหนด (ใช้โชว์ "Grab ค้างรับ")
create or replace function public.acct_balance_before(p_code text, p_date date)
returns numeric language sql stable security invoker set search_path = public as $$
  select coalesce(sum(l.debit - l.credit), 0)
  from journal_lines l join journal_entries e on e.id = l.entry_id
  where l.account_code = p_code and e.entry_date < p_date
$$;
grant execute on function public.acct_balance_before(text, date) to authenticated;
