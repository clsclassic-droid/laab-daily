-- 42 (17 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): ปุ่ม "สำรองข้อมูล" หาตารางเองอัตโนมัติ — ตารางที่เพิ่มในอนาคตติดไปในไฟล์สำรองเอง
-- คืนรายชื่อตารางทั้งหมดใน public + คอลัมน์สำหรับเรียงลำดับตอนแบ่งหน้า (primary key · ไม่มี pk = ทุกคอลัมน์)
-- อ่าน catalog อย่างเดียว ไม่แตะข้อมูล · ข้ามตารางของระบบสำรองเอง (backup_*)
create or replace function public.backup_table_list()
returns table(name text, pk text)
language sql stable security invoker set search_path = public, pg_catalog as $$
  select c.relname::text,
         coalesce(
           (select string_agg(a.attname, ',' order by array_position(i.indkey::int2[], a.attnum))
              from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
             where i.indrelid = c.oid and i.indisprimary),
           (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
             where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition and c.relname not like 'backup\_%'
    and auth.uid() is not null
  order by 1
$$;
revoke all on function public.backup_table_list() from public, anon;
grant execute on function public.backup_table_list() to authenticated;
