do $outer$ declare
 v_id uuid; d int; dt date; cover bool; pn numeric; dd numeric; po numeric; p numeric; r record; vno text;
begin
for d in 1..13 loop
 dt := make_date(2026,12,d); cover := d not in (5,6,7);
 for r in select * from (values ('พี่แสน',570,d>=11),('นุ้ย',360,d>=11),('พี่เอ๋',570,true),('น้าถ้ำ',360,true),('น้าศรี',460,true),('พี่บุญ',360,false),('พี่ส้ม',350,false),
   ('เสือ',350,false),('แมงปอ',350,false),('พี่ป้อม',360,false)) t(n,a,df)
   where (t.n not in ('เสือ','แมงปอ') or d in (1,2)) and (t.n<>'พี่ป้อม' or not cover) loop
  insert into staff_attendance(entity,work_date,employee_id,amount,extra_amount,deduct_amount,wash_amount,deferred,advance_deducted,updated_at)
   select 'NS',dt,id,r.a,0,0,case when r.n='น้าศรี' then 100 else 0 end,r.df,0,now() from employees where entity='NS' and name=r.n;
 end loop;
 select coalesce(sum(amount) filter (where not deferred),0), coalesce(sum(amount) filter (where deferred),0) into pn, dd from staff_attendance where entity='NS' and work_date=dt;
 po := 400 + case when cover then 460 else 0 end; p := pn + po;
 if d <= 10 then
  update daily_sales set amount=amount+p where entity='NS' and sale_date=dt and channel='cash';
  vno := 'RJ-6912'||lpad(d::text,2,'0')||'-A';
  update journal_lines set debit=debit+p where account_code='1010-NS' and entry_id=(select id from journal_entries where entity='NS' and voucher_no=vno);
  update journal_lines set credit=credit+p where account_code='4010-NS' and entry_id=(select id from journal_entries where entity='NS' and voucher_no=vno);
 end if;
 if exists(select 1 from cash_counts where entity='NS' and count_date=dt) then update cash_counts set cash_out=po, cash_out_to='pool' where entity='NS' and count_date=dt;
 else insert into cash_counts(entity,count_date,opening_cash,cash_out,cash_out_to) values('NS',dt,0,po,'pool'); end if;
 vno := 'RJ-6912'||lpad(d::text,2,'0');
 insert into journal_entries(entity,entry_date,voucher_no,description,source_type) values('NS',dt,vno||'-B','ต้นทุนและค่าใช้จ่ายที่จ่ายเงินสด','purchase_cash') returning id into v_id;
 insert into journal_lines(entry_id,account_code,debit,credit) values(v_id,'6010-NS',pn,0),(v_id,'1010-NS',0,pn);
 insert into journal_entries(entity,entry_date,voucher_no,description,source_type) values('NS',dt,vno||'-K','ค่าแรงที่ฝากไว้ (ค้างจ่าย)','wage_deferred') returning id into v_id;
 insert into journal_lines(entry_id,account_code,debit,credit) values(v_id,'6010-NS',dd,0),(v_id,'2020-NS',0,dd);
 insert into journal_entries(entity,entry_date,voucher_no,description,source_type) values('NS',dt,vno||'-G','เอาเงินสดออก — เข้ากองกลาง','cash_out') returning id into v_id;
 insert into journal_lines(entry_id,account_code,debit,credit) values(v_id,'3020-NS',po,0),(v_id,'1010-NS',0,po);
 if d >= 11 then
  insert into journal_entries(entity,entry_date,voucher_no,description,source_type) values('GBS',dt,'IC-GBS-2612'||lpad(d::text,2,'0')||'-W','ค่าแรงพี่ซัน — ร้านก๋วยเตี๋ยวจ่ายแทน (กองกลาง)','other') returning id into v_id;
  insert into journal_lines(entry_id,account_code,debit,credit) values(v_id,'6010-GBS',400,0),(v_id,'3010-GBS',0,400);
 end if;
 if cover then
  insert into journal_entries(entity,entry_date,voucher_no,description,source_type) values('GBK',dt,'IC-GBK-2612'||lpad(d::text,2,'0')||'-W','ค่าแรงพี่ป้อม (ทำแทนเกด) — ร้านก๋วยเตี๋ยวจ่ายแทน (กองกลาง)','other') returning id into v_id;
  insert into journal_lines(entry_id,account_code,debit,credit) values(v_id,'6010-GBK',460,0),(v_id,'3010-GBK',0,460);
 end if;
end loop;
--CHECK
end $outer$;
