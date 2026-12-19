-- DB 49 (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:33 · ข้อ 9): ค่าแรงซัน/เกด "จ่ายจากลิ้นชัก" ร้านอื่น → ตั้งหนี้ระหว่างร้าน (แทน "กองกลางจ่ายแทน" DB 38)
--  · paid_by_entity = ร้านที่เอาเงินสดลิ้นชักจ่าย (null = ร้านตัวเอง) ใน staff_attendance / staff_wage_payments / staff_advances
--  · ร้านของพนักงาน: หน้าซัน/เกด ลงบัญชีเอง Cr เจ้าหนี้ระหว่างร้าน (แทน 1010)
--  · ร้านที่จ่าย: ทริกเกอร์ลงใบ WG- source 'wage_ic' Dr ลูกหนี้ระหว่างร้าน / Cr เงินสด 1010 (หน้าร้านที่จ่ายหักเงินที่ควรมีในลิ้นชัก)
--  · ร้านที่จ่ายล็อก/ปิดยอดวันนั้นแล้ว → บันทึกไม่ได้
alter table journal_entries drop constraint journal_entries_source_type_check;
alter table journal_entries add constraint journal_entries_source_type_check check (source_type = any (array['sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other','staff_advance','payroll','monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw','gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff','cash_out','vat_accrual','vat_payment','gb_wage','gb_wage_pay','wage_deferred','wage_payout','ft_wage','ft_wage_pay','shop_count','wage_ic']));
alter table staff_attendance    add column if not exists paid_by_entity text check (paid_by_entity in ('LS','NS','GBS','GBK','FT'));
alter table staff_wage_payments add column if not exists paid_by_entity text check (paid_by_entity in ('LS','NS','GBS','GBK','FT'));
alter table staff_advances      add column if not exists paid_by_entity text check (paid_by_entity in ('LS','NS','GBS','GBK','FT'));

create or replace function public.wage_ic_lock(p_ent text, p_date date) returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  if p_ent in ('GBS','GBK') and exists (select 1 from cash_counts where entity = p_ent and count_date = p_date and (is_closed or is_locked)) then
    raise exception '% ปิดยอดวันที่ % แล้ว — ไปหน้าลูกชิ้นปิ้ง กด "ปลดล็อก" ก่อน แล้วค่อยบันทึกใหม่', ic_ent_name(p_ent), th_date_short(p_date);
  end if;
  perform shop_lock_check(p_ent, p_date);
end $$;

create or replace function public.wage_ic_post() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare j jsonb; o jsonb; d date; amt numeric; kind text; pb text; ent text; icg inv_ic_accounts%rowtype; pa inv_entity_accounts%rowtype; nm text;
begin
  if tg_op in ('UPDATE','DELETE') then
    o := to_jsonb(old);
    if o->>'paid_by_entity' is not null and o->>'paid_by_entity' <> o->>'entity' then
      perform wage_ic_lock(o->>'paid_by_entity', coalesce(o->>'work_date', o->>'pay_date', o->>'advance_date')::date);
    end if;
    delete from journal_entries where source_type = 'wage_ic' and source_id = (o->>'id')::uuid;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  j := to_jsonb(new); pb := j->>'paid_by_entity'; ent := j->>'entity';
  if pb is null or pb = ent then return new; end if;
  d := coalesce(j->>'work_date', j->>'pay_date', j->>'advance_date')::date;
  if tg_table_name = 'staff_attendance' then
    kind := 'ค่าแรง';
    amt := case when coalesce((j->>'deferred')::boolean,false) then 0
                else coalesce((j->>'amount')::numeric,0) - least(coalesce((j->>'advance_deducted')::numeric,0), coalesce((j->>'amount')::numeric,0)) end;
  elsif tg_table_name = 'staff_wage_payments' then
    kind := 'รับเงินที่ฝาก'; amt := case when coalesce((j->>'is_offset')::boolean,false) then 0 else coalesce((j->>'amount')::numeric,0) end;
  else
    kind := 'เบิก'; amt := case when coalesce((j->>'is_offset')::boolean,false) or j->>'payment_method' = 'transfer' then 0 else coalesce((j->>'amount')::numeric,0) end;
  end if;
  perform wage_ic_lock(pb, d);
  if amt = 0 then return new; end if;
  select * into icg from inv_ic_accounts where entity = pb and counterparty = ent;
  select * into pa from inv_entity_accounts where entity = pb;
  if icg.entity is null or pa.cash_account is null then raise exception 'ไม่มีบัญชีหนี้ระหว่างร้าน % ↔ %', pb, ent; end if;
  select name into nm from employees where id = (j->>'employee_id')::uuid;
  perform wh_je(pb, d, 'WG-' || to_char(d,'YYMMDD') || '-' || upper(left(replace(j->>'id','-',''),8)),
    'จ่ายค่าแรงแทน' || ic_ent_name(ent) || ' (ค้างรับ): ' || coalesce(nm,'พนักงาน') || ' ' || kind, 'wage_ic', (j->>'id')::uuid, jsonb_build_array(
    jsonb_build_object('a',icg.recv_account,'dr',amt,'cr',0,'m',null),
    jsonb_build_object('a',pa.cash_account,'dr',0,'cr',amt,'m',null)));
  return new;
end $$;

drop trigger if exists wage_ic_post on staff_attendance;
drop trigger if exists wage_ic_post on staff_wage_payments;
drop trigger if exists wage_ic_post on staff_advances;
create trigger wage_ic_post after insert or update or delete on staff_attendance    for each row execute function wage_ic_post();
create trigger wage_ic_post after insert or update or delete on staff_wage_payments for each row execute function wage_ic_post();
create trigger wage_ic_post after insert or update or delete on staff_advances      for each row execute function wage_ic_post();
