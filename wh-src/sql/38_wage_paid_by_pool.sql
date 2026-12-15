-- 38: ค่าแรงซัน/เกด "กองกลางจ่ายแทน" (15 ธ.ค. 2569 บอสหนึ่ง "แก้เลย")
-- true = เงินไม่ได้ออกจากลิ้นชักร้าน (เช่น ลิ้นชักร้านก๋วยเตี๋ยวจ่ายพี่ซัน/พี่ป้อม แล้วเอาเงินออกเข้ากองกลาง)
-- ค่าแรงยังเป็นต้นทุนร้านนั้น · ใบบัญชี Cr 3010 แทน Cr 1010 · ไม่นับในเงินสดที่ควรมีในลิ้นชัก
alter table public.staff_attendance    add column if not exists paid_by_pool boolean not null default false;
alter table public.staff_wage_payments add column if not exists paid_by_pool boolean not null default false;
alter table public.staff_advances      add column if not exists paid_by_pool boolean not null default false;
