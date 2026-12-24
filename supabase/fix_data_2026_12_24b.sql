-- 24 ธ.ค. 2569 11:51 บอสหนึ่ง: ค่าไฟก๋วยเตี๋ยว 2,579.81 → งวด พ.ย. · เกดไม่มา 5–7, 14, 15 · ย้ายค่าแรงพี่ป้อม 17–23 จากก๋วยเตี๋ยวไปร้านเกด (รันแล้ว ห้ามรันซ้ำ)
do $$
declare n int; bad int; emp uuid; pom uuid; r record; days date[] := array['2026-12-05','2026-12-06','2026-12-07','2026-12-14','2026-12-15']::date[];
begin
  update monthly_expenses set period='2026-11', journal_entry_id=null, updated_at=now() where entity='NS' and period='2026-12' and account_code='6120-NS' and amount=2579.81;
  get diagnostics n = row_count; if n <> 1 then raise exception 'ค่าไฟ %', n; end if;
  perform wh_post_monthly('NS','2026-12'); perform wh_post_monthly('NS','2026-11');
  delete from staff_attendance x using employees e where e.id=x.employee_id and e.name='เกด' and x.entity='GBK' and x.amount=490 and x.work_date=any(days);
  get diagnostics n = row_count; if n <> 5 then raise exception 'เกด att %', n; end if;
  delete from journal_entries where entity='GBK' and source_type='gb_wage' and voucher_no like 'GBK-%-W' and entry_date=any(days);
  get diagnostics n = row_count; if n <> 5 then raise exception 'เกด je %', n; end if;
  update cash_counts set counted_cash=counted_cash+490, expected_cash=expected_cash+490 where entity='GBK' and count_date=any(days);
  get diagnostics n = row_count; if n <> 5 then raise exception 'เกด cash %', n; end if;
  select id into pom from employees where entity='NS' and name='พี่ป้อม';
  insert into employees(entity,name,pay_type,rate,is_active,sort_order) values ('GBK','พี่ป้อม','daily',460,true,20) returning id into emp;
  update cash_counts set is_locked=false where entity='NS' and count_date='2026-12-17' and is_locked;
  get diagnostics n = row_count; if n <> 1 then raise exception 'ล็อก %', n; end if;
  n := 0;
  for r in select id, work_date d, amount a from staff_attendance where entity='NS' and employee_id=pom and work_date between '2026-12-17' and '2026-12-23' and not deferred and advance_deducted=0 and wash_amount=0 order by 2 loop
    -- ลดค่าแรงเงินสดในใบร้านก๋วยเตี๋ยว (ลิ้นชักจ่ายเท่าเดิม แต่ย้ายไปเป็นลูกหนี้ร้านเกด ใบ WG จาก trigger)
    update journal_lines l set debit=l.debit-r.a from journal_entries e where e.id=l.entry_id and e.entity='NS' and e.entry_date=r.d and e.source_type='purchase_cash' and l.account_code='6010-NS' and l.debit>r.a;
    if not found then raise exception 'NS 6010 %', r.d; end if;
    update journal_lines l set credit=l.credit-r.a from journal_entries e where e.id=l.entry_id and e.entity='NS' and e.entry_date=r.d and e.source_type='purchase_cash' and l.account_code='1010-NS' and l.credit>r.a;
    if not found then raise exception 'NS 1010 %', r.d; end if;
    update staff_attendance set entity='GBK', employee_id=emp, paid_by_entity='NS', note='ทำแทนเกด', updated_at=now() where id=r.id;
    perform wh_je('GBK', r.d, 'GBK-'||to_char(r.d,'YYMMDD')||'-W', 'ค่าแรง เกด (เช็คชื่อ)', 'gb_wage', null, jsonb_build_array(
      jsonb_build_object('a','6010-GBK','dr',r.a,'cr',0,'m',null), jsonb_build_object('a','2102-GBK','dr',0,'cr',r.a,'m','ร้านก๋วยเตี๋ยวจ่ายแทน (ค้างจ่าย)')));
    n := n+1;
  end loop;
  if n <> 7 then raise exception 'ป้อม %', n; end if;
  update cash_counts set is_locked=true where entity='NS' and count_date='2026-12-17';
  select count(*) into bad from (select 1 from journal_entries e join journal_lines l on l.entry_id=e.id where e.entry_date>='2026-11-01' group by e.id having abs(sum(l.debit)-sum(l.credit))>0.004) x;
  if bad>0 then raise exception 'ใบไม่สมดุล %', bad; end if;
  select count(*) into bad from ic_balances('2026-12-31') where abs(owed-mirror)>0.004; if bad>0 then raise exception 'หนี้ไม่ตรง %', bad; end if;
end $$;
