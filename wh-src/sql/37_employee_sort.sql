-- 37: ลำดับพนักงาน (15 ธ.ค. 2569 บอสหนึ่ง "ทำทุกร้านเลย") — ปุ่ม ▲▼ ในจัดการพนักงานทุกร้าน
-- ค่าตั้งต้น = ลำดับตามชื่อที่เห็นอยู่เดิม (ทีละร้าน ห่างกัน 10) · คนที่เพิ่มใหม่ (null) ไปอยู่ท้าย
alter table public.employees add column if not exists sort_order integer;
update public.employees e set sort_order = s.rn * 10
from (select id, row_number() over (partition by entity order by name) as rn from public.employees) s
where e.id = s.id and e.sort_order is null;
