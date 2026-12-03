-- 3 ธ.ค. 2569 — หน้ารายวัน: ไทยช่วยไทยโอนเข้าธนาคาร
alter table public.cash_counts add column if not exists thai_in numeric(14,2) not null default 0;
