-- 72 · น้ำจิ้ม เล็ก/กลาง/ใหญ่ เปลี่ยนหน่วย ถุง → แกลลอน (30 ธ.ค. 2569 บอสหนึ่ง) · เพิ่มสินค้าใหม่เลือกหน่วย แกลลอน ได้
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.ft_save_business(jsonb)'::regprocedure);
  n := replace(d, $x$('กก.','ขวด','ถุง')$x$, $x$('กก.','ขวด','แกลลอน','ถุง')$x$);
  if n = d and position('แกลลอน' in d) = 0 then raise exception 'ไม่พบจุดแก้ใน ft_save_business'; end if;
  execute n;
end $do$;
update public.ft_products set unit = 'แกลลอน' where legacy_key in ('น้ำจิ้ม (เล็ก)', 'น้ำจิ้ม (กลาง)', 'น้ำจิ้ม (ใหญ่)') and unit = 'ถุง';
