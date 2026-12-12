-- 13 ธ.ค. 2569 บอสหนึ่ง "ก แก้เลย": ช่อง "ค่าแรงพิเศษ" ในการ์ดค่าแรงโรงลูกชิ้น
-- amount ยังเป็นยอดรวมของวัน (ค่าแรง + พิเศษ) เหมือนเดิม → trigger ลงบัญชี / ตารางค่าแรงคลังกลาง / ยอดฝาก ไม่ต้องแก้
-- extra_amount = ส่วนที่เป็นค่าแรงพิเศษ (เก็บแยกไว้ย้อนดู)
alter table public.staff_attendance add column if not exists extra_amount numeric not null default 0;
