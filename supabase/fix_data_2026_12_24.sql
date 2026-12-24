-- 24 ธ.ค. 2569 บอสหนึ่ง ข้อ 2–4: ค่าแรงซันซ้ำ · เกดหยุดวันที่พี่ป้อมแทน · กระเทียม 1 ถุง = 9 กก.
do $$
declare n int; g uuid; a numeric; lk jsonb; bad int; days date[] := array['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']::date[];
begin
  -- ซัน 11–13: ลบใบลงมือที่ซ้ำกับการ์ดค่าแรง
  delete from journal_entries where entity='GBS' and voucher_no in ('IC-GBS-261211-W','IC-GBS-261212-W','IC-GBS-261213-W');
  get diagnostics n = row_count; if n <> 3 then raise exception 'ซัน %', n; end if;
  -- เกด 10 วันที่หยุด: ลบเช็คชื่อ + ใบค่าแรง 490 แล้วคืนเงินนับจริง/เงินที่ควรมี (เดิมหัก 490 ไว้ 16 ธ.ค.)
  delete from staff_attendance x using employees e where e.id=x.employee_id and e.name='เกด' and x.entity='GBK' and x.amount=490 and x.work_date=any(days);
  get diagnostics n = row_count; if n <> 10 then raise exception 'เกด att %', n; end if;
  delete from journal_entries where entity='GBK' and source_type='gb_wage' and voucher_no like 'GBK-%-W' and entry_date=any(days);
  get diagnostics n = row_count; if n <> 10 then raise exception 'เกด je %', n; end if;
  update cash_counts set counted_cash=counted_cash+490, expected_cash=expected_cash+490 where entity='GBK' and count_date=any(days);
  get diagnostics n = row_count; if n <> 10 then raise exception 'เกด cash %', n; end if;
  -- กระเทียม
  select id into g from inv_items where name='กระเทียม';
  update inv_items set buy_unit='ถุง', pack_qty=9, show_pack=true, updated_at=now() where id=g;
  create temp table _lk on commit drop as select id from cash_counts where entity in ('LS','NS') and count_date in ('2026-12-14','2026-12-16','2026-12-20','2026-12-21') and is_locked;
  update cash_counts set is_locked=false where id in (select id from _lk);
  update inv_purchases set qty=qty*9, unit_price=round(amount/(qty*9),4) where item_id=g and purchase_date in ('2026-12-14','2026-12-16','2026-12-20','2026-12-21') and unit_price>400;
  get diagnostics n = row_count; if n <> 4 then raise exception 'กระเทียมซื้อ %', n; end if;
  -- ต้นทุนเฉลี่ยหลังซื้อ 14 ธ.ค. = ของเดิม 32 กก. + 90 กก.
  select round((sum(v))/(sum(q)),4) into a from (
    select qty q, amount-vat_amount v from inv_purchases where item_id=g and for_loc='main' and purchase_date<='2026-12-14'
    union all select -qty, -qty*unit_cost from inv_moves where item_id=g and from_loc='main' and move_date<'2026-12-14') z;
  alter table inv_moves disable trigger inv_moves_a_wh_cost;
  update inv_moves set unit_cost=a where item_id=g and from_loc='main' and move_date>='2026-12-14';
  get diagnostics n = row_count; if n <> 3 then raise exception 'กระเทียมเบิก %', n; end if;
  alter table inv_moves enable trigger inv_moves_a_wh_cost;
  update cash_counts set is_locked=true where id in (select id from _lk);
  select count(*) into bad from (select 1 from journal_entries e join journal_lines l on l.entry_id=e.id where e.entry_date>='2026-12-01' group by e.id having abs(sum(l.debit)-sum(l.credit))>0.004) x;
  if bad>0 then raise exception 'ใบไม่สมดุล %', bad; end if;
end $$;
