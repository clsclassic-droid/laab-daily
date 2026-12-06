-- 6 ธ.ค. 2569 (บอสหนึ่ง "ตกลง" 22:49): ค่าแรงรายวัน "ฝากไว้" แล้วมารับวันหลัง — ใช้ทุกร้าน (LS NS GBS GBK)
-- เช็คชื่อ: ค่าแรงเป็นรายจ่ายวันนั้นเสมอ · deferred=false จ่ายสดจากลิ้นชัก · deferred=true ค้างจ่าย (2020-ร้าน)
-- staff_wage_payments = วันที่มารับเงินที่ฝาก: Dr 2020 / Cr 1010 (ไม่ใช่รายจ่ายซ้ำ)
alter table public.staff_attendance add column if not exists deferred boolean not null default false;

create table if not exists public.staff_wage_payments (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('LS','NS','FT','GBS','GBK')),
  pay_date date not null,
  employee_id uuid not null references public.employees(id) on delete cascade,
  amount numeric not null check (amount > 0),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists staff_wage_payments_ent_date on public.staff_wage_payments(entity, pay_date);
alter table public.staff_wage_payments enable row level security;
drop policy if exists "authenticated full access" on public.staff_wage_payments;
create policy "authenticated full access" on public.staff_wage_payments for all to authenticated using (true) with check (true);

insert into public.accounts (code, entity, name, account_type, normal_balance, is_active, notes)
values ('2020-GBS','GBS','ค่าแรงค้างจ่าย - ลูกชิ้นปิ้งซัน','liability','credit',true,'ค่าแรงที่พนักงานฝากไว้ มารับวันหลัง'),
       ('2020-GBK','GBK','ค่าแรงค้างจ่าย - ลูกชิ้นปิ้งเกด','liability','credit',true,'ค่าแรงที่พนักงานฝากไว้ มารับวันหลัง')
on conflict (code) do nothing;

-- ประเภทใบบัญชีใหม่: gb_wage / gb_wage_pay (ซัน เกด) · wage_deferred / wage_payout (ร้านลาบ ก๋วยเตี๋ยว)
alter table public.journal_entries drop constraint journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check CHECK (source_type = ANY (ARRAY['sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other','staff_advance','payroll','monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw','gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff','cash_out','vat_accrual','vat_payment','gb_wage','gb_wage_pay','wage_deferred','wage_payout']));
