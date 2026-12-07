-- 8 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 00:51): ตารางค่าแรงรายเดือนหน้าคลังกลาง + เบิกล่วงหน้า + หักเบิกจากค่าแรง
--   staff_attendance.advance_deducted = ค่าแรงวันนั้นที่หักคืนเงินเบิก (ไม่ออกจากลิ้นชัก) → Cr 1032 แทน Cr 1010
--   เบิกล่วงหน้า (รับเงินเกินยอดฝาก) = staff_advances (Dr 1032 / Cr 1010) ใช้ได้ทุกร้าน รวมซัน/เกด
alter table public.staff_attendance add column if not exists advance_deducted numeric not null default 0;
alter table public.staff_attendance drop constraint if exists staff_attendance_advance_deducted_check;
alter table public.staff_attendance add constraint staff_attendance_advance_deducted_check
  check (advance_deducted >= 0); -- ไม่บังคับ <= amount (หน้าร้านแก้ยอดค่าแรงได้) · ตอนลงบัญชีใช้ min(หักเบิก, ค่าแรง)
comment on column public.staff_attendance.advance_deducted is 'ค่าแรงวันนี้ที่หักคืนเงินเบิกล่วงหน้า (Cr 1032) — ส่วนที่เหลือจ่ายสด/ฝากตาม deferred (8 ธ.ค. 2569)';

insert into public.accounts (code, entity, name, account_type, normal_balance, is_active, notes)
values ('1032-GBS','GBS','ลูกหนี้พนักงาน (เงินเบิกล่วงหน้า) - ลูกชิ้นปิ้งซัน','asset','debit',true,'เงินเบิกล่วงหน้า หักคืนจากค่าแรงรายวัน'),
       ('1032-GBK','GBK','ลูกหนี้พนักงาน (เงินเบิกล่วงหน้า) - ลูกชิ้นปิ้งเกด','asset','debit',true,'เงินเบิกล่วงหน้า หักคืนจากค่าแรงรายวัน')
on conflict (code) do nothing;
