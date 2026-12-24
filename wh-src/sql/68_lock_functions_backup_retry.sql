-- 24 ธ.ค. 2569 บอสหนึ่ง "1. แก้เลย"
-- (1) ปิดการเรียกฟังก์ชันโดยไม่ล็อกอิน: ทุกฟังก์ชันใน public เรียกได้เฉพาะผู้ล็อกอิน (authenticated) และ service_role
do $$
declare r record;
begin
  for r in select p.oid::regprocedure::text f,
                  has_function_privilege('authenticated', p.oid, 'EXECUTE') au,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') sv
           from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
             and p.proowner = 'postgres'::regrole and has_function_privilege('anon', p.oid, 'EXECUTE') loop
    execute format('revoke execute on function %s from public, anon', r.f);
    if r.au then execute format('grant execute on function %s to authenticated', r.f); end if;
    if r.sv then execute format('grant execute on function %s to service_role', r.f); end if;
  end loop;
end $$;
-- ฟังก์ชันที่สร้างใหม่ต่อไปก็ไม่เปิดให้คนไม่ล็อกอิน
alter default privileges for role postgres in schema public revoke execute on functions from anon;
alter default privileges for role postgres revoke execute on functions from public;

-- (2) สำรองกลางคืน: ชิ้นที่ค้าง/ผิด หรือได้แถวน้อยกว่าจริง → เรียกซ้ำเอง (ครั้งละไม่เกิน 10 ชิ้น กันแน่น)
create or replace function public.backup_retry(p_date date default null)
returns integer language plpgsql security definer set search_path to '' as $$
declare v_date date; r record; t record; v_cnt bigint; n int := 0;
begin
  v_date := coalesce(p_date, (select max(run_date) from public.backup_jobs));
  -- ทุกชิ้นเสร็จแต่ได้น้อยกว่าที่นับไว้ (มีคนลบแถวระหว่างสำรอง) → นับใหม่แล้วสำรองตารางนั้นซ้ำ
  for t in select j.scope, j.table_name from public.backup_jobs j where j.run_date = v_date
           group by 1, 2 having bool_and(j.status = 'ok') and coalesce(sum(j.rows), 0) < max(j.expected_total) loop
    execute format('select count(*) from public.%I x %s', t.table_name,
      coalesce((select case when t.scope = 'live' then p.live_sql else p.history_sql end from public.backup_plan p where p.table_name = t.table_name), '')) into v_cnt;
    update public.backup_jobs set expected_total = v_cnt, status = 'queued', rows = null
     where run_date = v_date and scope = t.scope and table_name = t.table_name;
  end loop;
  for r in select id from public.backup_jobs where run_date = v_date and status <> 'ok'
             and created_at < now() - interval '3 minutes' order by id limit 10 loop
    perform public.backup_call(jsonb_build_object('mode', 'part', 'job_id', r.id)); n := n + 1;
  end loop;
  return n;
end $$;

-- สรุปผล: ได้แถวเกินที่นับไว้ = มีคนลงข้อมูลเพิ่มระหว่างสำรอง ไม่ถือว่าพลาด (เดิมขึ้นไม่ครบทั้งที่ครบ)
drop function public.backup_finalize();
create function public.backup_finalize(p_date date default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_date date; v_last date; s text; v_bad jsonb; v_ok boolean; v_out jsonb := '{}';
begin
  select max(run_date) into v_last from public.backup_jobs;
  v_date := coalesce(p_date, v_last);
  if v_date is null then return '{}'; end if;
  for s in select distinct scope from public.backup_jobs where run_date = v_date loop
    select coalesce(jsonb_agg(x), '[]') into v_bad from (
      select table_name, max(expected_total) expected, coalesce(sum(rows), 0) saved,
             count(*) filter (where status <> 'ok') failed_parts, max(error) error
      from public.backup_jobs where run_date = v_date and scope = s
      group by table_name
      having count(*) filter (where status <> 'ok') > 0 or coalesce(sum(rows), 0) < max(expected_total)) x;
    v_ok := jsonb_array_length(v_bad) = 0;
    insert into public.backup_summary(run_date, scope, ok, tables, total_rows, total_bytes, detail)
    select v_date, s, v_ok, count(distinct table_name), coalesce(sum(rows), 0), coalesce(sum(bytes), 0), v_bad
    from public.backup_jobs where run_date = v_date and scope = s
    on conflict (run_date, scope) do update set ok = excluded.ok, tables = excluded.tables, total_rows = excluded.total_rows,
      total_bytes = excluded.total_bytes, detail = excluded.detail, checked_at = now();
    v_out := v_out || jsonb_build_object(s, v_ok);
  end loop;
  if v_date = v_last then
    perform public.backup_call(jsonb_build_object('mode', 'cleanup', 'keep_days', 30));
    delete from public.backup_jobs where run_date < v_date - 40;
  end if;
  return v_out;
end $$;
revoke all on function public.backup_retry(date), public.backup_finalize(date) from public, anon, authenticated;
-- ตี 3:05 / 3:10 / 3:15 / 3:20 / 3:25 ลองซ้ำ ก่อนสรุปผลตี 3:30
select cron.schedule('laab-backup-retry', '5,10,15,20,25 20 * * *', 'select public.backup_retry()');
