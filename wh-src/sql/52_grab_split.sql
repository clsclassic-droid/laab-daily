-- 20 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 03:39): ยอด Grab ตามรอบร้าน (16:00–04:00) ร้านลาบ/ก๋วยเตี๋ยว ตั้งแต่รอบร้าน 19 ธ.ค. 2569
--   อีเมล Grab มีแค่ยอดรวมทั้งวันตามปฏิทิน (00:00–24:00, หลังหักค่าคอม) → ตอนปิดร้านจดยอด "วันนี้" ในแอป Grab (= 00:00–04:00 ของรอบนี้)
--   ยอด Grab รอบร้าน D = grab_email(D) − grab_after(D−1) + grab_after(D)   (คิดในหน้าเว็บ เติม daily_sales channel grab)
alter table public.cash_counts add column if not exists grab_after numeric(12,2);
alter table public.cash_counts add column if not exists grab_email numeric(12,2);
comment on column public.cash_counts.grab_after is 'Grab หลังเที่ยงคืน (00:00–ปิดร้าน) ดูในแอป Grab ตอนปิดร้าน — หลังหักค่าคอม (20 ธ.ค. 2569)';
comment on column public.cash_counts.grab_email is 'ยอดอีเมล Grab ทั้งวันตามปฏิทิน (00:00–24:00) วันที่นี้ — หลังหักค่าคอม (20 ธ.ค. 2569)';
