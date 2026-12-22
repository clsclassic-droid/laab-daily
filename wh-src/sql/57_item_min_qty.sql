-- 57) เตือนของใกล้หมดในคลังกลาง (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 09:44)
--   min_qty = เตือนเมื่อเหลือต่ำกว่านี้ (หน่วยเล็ก) · ว่าง = ไม่เตือน · 0 = เตือนเมื่อหมด · หน้าเว็บเป็นคนเทียบกับยอดคงเหลือ
alter table public.inv_items add column if not exists min_qty numeric check (min_qty is null or min_qty >= 0);
comment on column public.inv_items.min_qty is 'เตือนเมื่อของในคลังกลางเหลือต่ำกว่านี้ (หน่วยเล็ก) · ว่าง = ไม่เตือน · 0 = เตือนเมื่อหมด';
