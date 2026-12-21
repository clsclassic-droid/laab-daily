-- 21 ธ.ค. 2569 บอสหนึ่งเลือก "แบบใหม่" 14:05 — VAT ตามชื่อผู้เสียภาษี
-- บอสยืนยัน: โรงลูกชิ้น/ซัน/เกด ชื่อผู้เสียภาษีเดียวกับร้านก๋วยเตี๋ยว (จด VAT แล้ว) · ร้านลาบคนละชื่อ
--   1) wh_post_vat FT: ฐาน VAT ไม่รวมบิลที่ขายให้ร้านในกลุ่มเดียวกัน (ใบที่มีลูกหนี้ 1142-FT ก๋วยเตี๋ยว / 1144-FT เกด / 1145-FT ซัน)
--      ขายให้ร้านลาบ (1141-FT) ยังคิด VAT (คนละชื่อผู้เสียภาษี)
--   2) wh_overview: ไม่นับใบจ่าย VAT (vat_payment) เป็นยอดขาย (เดิม Dr ภาษีขายตอนจ่ายทำให้ยอดขายเดือนที่จ่ายลดลง)
--   3) จ่าย VAT แบบกลุ่ม (NS+FT+GBS+GBK) ยื่น ภ.พ.30 ใบเดียว · เงินออกจากร้านก๋วยเตี๋ยว
--      ร้านในกลุ่ม: Dr ภาษีขาย / Cr ภาษีซื้อ / Cr เจ้าหนี้ระหว่างกิจการ (ร้านก๋วยเตี๋ยว)
--      ร้านก๋วยเตี๋ยว: Dr ภาษีขาย / Cr ภาษีซื้อ / Dr ลูกหนี้ระหว่างกิจการ (ร้านในกลุ่ม) / Cr เงินสด|ธนาคาร / ส่วนต่าง 6380-NS
--      vat_payments: แถว NS amount = ยอดจ่ายจริงทั้งกลุ่ม · แถวร้านอื่น amount = ส่วนของร้านนั้น paid_by = 'NS'

alter table vat_payments add column if not exists paid_by text check (paid_by in ('LS', 'NS', 'FT', 'GBS', 'GBK'));

create or replace function public.vat_group(p_ent text) returns text[] language sql immutable as
$$ select case when p_ent = 'LS' then array['LS'] else array['NS', 'FT', 'GBS', 'GBK'] end $$;

create or replace function public.wh_post_vat(p_ent text, p_period text) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare d_start date; d_end date; gross numeric; v numeric; v_no text;
begin
  if p_period !~ '^\d{4}-\d{2}$' then raise exception 'period ผิดรูปแบบ'; end if;
  if p_ent not in ('LS', 'NS', 'FT') or p_period < '2026-12' then return; end if;
  d_start := to_date(p_period || '-01', 'YYYY-MM-DD');
  d_end := (d_start + interval '1 month' - interval '1 day')::date;
  delete from journal_entries where entity = p_ent and entry_date = d_end and source_type = 'vat_accrual';
  select coalesce(sum(l.credit - l.debit), 0) into gross
    from journal_entries j join journal_lines l on l.entry_id = j.id
   where j.entity = p_ent and j.entry_date between d_start and d_end
     and l.account_code = any (case when p_ent = 'FT'
           then array['4010-FT', '4020-FT', '4030-FT', '4040-FT', '4050-FT', '4060-FT']
           else array['4010-' || p_ent, '4020-' || p_ent, '4030-' || p_ent, '4040-' || p_ent] end)
     -- 21 ธ.ค. 2569: FT ขายให้ร้านชื่อเดียวกัน (ก๋วยเตี๋ยว/เกด/ซัน) = ย้ายของภายใน ไม่ใช่การขาย ไม่คิด VAT
     and not (p_ent = 'FT' and exists (select 1 from journal_lines z where z.entry_id = j.id
                                        and z.account_code in ('1142-FT', '1144-FT', '1145-FT')));
  v := round(gross * 7 / 107, 2);
  if v = 0 then return; end if;
  v_no := 'VA-' || right((extract(year from d_end)::int + 543)::text, 2) || to_char(d_end, 'MM');
  perform wh_je(p_ent, d_end, v_no, 'ตั้ง VAT ขาย (ยอดขาย×7/107) ' || p_period
      || case when p_ent = 'FT' then ' ไม่รวมขายให้ร้านในชื่อเดียวกัน' else '' end, 'vat_accrual', null,
    case when v > 0
      then jsonb_build_array(jsonb_build_object('a', '4990-' || p_ent, 'dr', v, 'cr', 0, 'm', 'ยอดขายรวม VAT ' || gross),
                             jsonb_build_object('a', vat_out_acc(p_ent), 'dr', 0, 'cr', v, 'm', null))
      else jsonb_build_array(jsonb_build_object('a', vat_out_acc(p_ent), 'dr', -v, 'cr', 0, 'm', null),
                             jsonb_build_object('a', '4990-' || p_ent, 'dr', 0, 'cr', -v, 'm', 'ยอดขายรวม VAT ' || gross)) end);
end $function$;

create or replace function public.wh_overview(p_from date, p_to date)
returns table(entity text, sales numeric, vat_out numeric, cost numeric, expense numeric, line_count bigint)
language sql stable set search_path to 'public' as $function$
  select e.entity,
    round(coalesce(sum(l.credit - l.debit) filter (where l.account_code like '4%'),0),2),
    round(coalesce(sum(l.credit - l.debit) filter (where l.account_code like '2200%' and coalesce(e.source_type, '') <> 'vat_payment'),0),2),
    round(coalesce(sum(l.debit - l.credit) filter (where l.account_code like '5%'),0),2),
    round(coalesce(sum(l.debit - l.credit) filter (where l.account_code like '6%'),0),2),
    count(*)
  from journal_entries e join journal_lines l on l.entry_id = e.id
  where e.entry_date between p_from and p_to
  group by e.entity order by e.entity
$function$;

-- ยอดภาษีขาย/ซื้อสะสม ณ สิ้นงวด (ไม่รวมใบจ่ายของงวดนี้เอง) → ยอดที่ล้างได้
create or replace function public.vat_bal(p_ent text, p_period text, out ob numeric, out ib numeric)
language sql stable set search_path to 'public' as $function$
  select round(greatest(coalesce(sum(l.credit - l.debit) filter (where l.account_code = vat_out_acc(p_ent)), 0), 0), 2),
         round(greatest(coalesce(sum(l.debit - l.credit) filter (where l.account_code = vat_in_acc(p_ent)), 0), 0), 2)
    from journal_entries j join journal_lines l on l.entry_id = j.id
   where j.entity = p_ent
     and j.entry_date <= (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date
     and not (j.source_type = 'vat_payment' and j.source_id in (select id from vat_payments where entity = p_ent and period = p_period))
$function$;

create or replace function public.wh_vat_unpay_group(p_ent text, p_period text) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare r record;
begin
  if exists (select 1 from vat_payments where entity = any (vat_group(p_ent)) and period > p_period) then
    raise exception 'มีการจ่าย VAT เดือนหลังจากนี้แล้ว — ลบเดือนหลังก่อน'; end if;
  for r in select id from vat_payments where entity = any (vat_group(p_ent)) and period = p_period loop
    update vat_payments set journal_entry_id = null where id = r.id;
    delete from journal_entries where source_type = 'vat_payment' and source_id = r.id;
    delete from vat_payments where id = r.id;
  end loop;
end $function$;

create or replace function public.wh_vat_pay_group(p_ent text, p_period text, p_date date, p_amount numeric, p_method text, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare head text; m text; b record; cin numeric; part numeric; total numeric := 0; v_id uuid; h_id uuid; diff numeric;
        ea record; pay_acc text; lines jsonb; hl jsonb := '[]'::jsonb; v_no text; ic record; d_end date;
begin
  if p_ent not in ('LS', 'NS', 'FT', 'GBS', 'GBK') then raise exception 'ไม่รู้จักกิจการ %', p_ent; end if;
  if coalesce(p_amount, -1) < 0 then raise exception 'ใส่ยอดที่จ่าย'; end if;
  head := (vat_group(p_ent))[1];
  if exists (select 1 from vat_payments where entity = any (vat_group(p_ent)) and period > p_period) then
    raise exception 'มีการจ่าย VAT เดือนหลังจากนี้แล้ว — ลบเดือนหลังก่อนถึงแก้เดือนนี้ได้'; end if;
  perform wh_vat_unpay_group(p_ent, p_period);
  foreach m in array vat_group(p_ent) loop perform wh_post_vat(m, p_period); end loop;
  d_end := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date;
  v_no := 'VP-' || right((extract(year from d_end)::int + 543)::text, 2) || to_char(d_end, 'MM');
  insert into vat_payments(entity, period, pay_date, amount, payment_method, note, paid_by)
    values (head, p_period, p_date, round(p_amount, 2), coalesce(p_method, 'cash'), nullif(trim(p_note), ''), head) returning id into h_id;
  foreach m in array vat_group(p_ent) loop
    select * into b from vat_bal(m, p_period);
    cin := least(b.ib, b.ob); part := round(b.ob - cin, 2); total := total + part;
    lines := '[]'::jsonb;
    if b.ob > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', vat_out_acc(m), 'dr', b.ob, 'cr', 0, 'm', 'ภาษีขายสะสม')); end if;
    if cin > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', vat_in_acc(m), 'dr', 0, 'cr', cin, 'm', 'ภาษีซื้อหักได้')); end if;
    if m = head then
      hl := lines;
    else
      if b.ob = 0 and cin = 0 then continue; end if;
      select * into ic from inv_ic_accounts where entity = m and counterparty = head;
      if part > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', ic.pay_account, 'dr', 0, 'cr', part, 'm', 'ร้าน' || ic_ent_name(head) || 'จ่าย VAT แทน')); end if;
      insert into vat_payments(entity, period, pay_date, amount, payment_method, note, paid_by)
        values (m, p_period, p_date, part, coalesce(p_method, 'cash'), 'ยื่นรวมกับร้าน' || ic_ent_name(head), head) returning id into v_id;
      perform wh_je(m, p_date, v_no, 'จ่าย VAT (ภ.พ.30) ' || p_period || ' ยื่นรวมกับร้าน' || ic_ent_name(head), 'vat_payment', v_id, lines);
      update vat_payments set journal_entry_id = (select id from journal_entries where source_type = 'vat_payment' and source_id = v_id limit 1) where id = v_id;
      if part > 0 then
        select * into ic from inv_ic_accounts where entity = head and counterparty = m;
        hl := hl || jsonb_build_array(jsonb_build_object('a', ic.recv_account, 'dr', part, 'cr', 0, 'm', 'จ่าย VAT แทน' || ic_ent_name(m)));
      end if;
    end if;
  end loop;
  select * into ea from inv_entity_accounts where entity = head;
  pay_acc := case when p_method = 'transfer' and ea.bank_account is not null then ea.bank_account else ea.cash_account end;
  if p_amount > 0 then hl := hl || jsonb_build_array(jsonb_build_object('a', pay_acc, 'dr', 0, 'cr', round(p_amount, 2), 'm', 'จ่าย VAT')); end if;
  diff := round(p_amount - total, 2);
  if diff > 0 then hl := hl || jsonb_build_array(jsonb_build_object('a', '6380-' || head, 'dr', diff, 'cr', 0, 'm', 'จ่ายมากกว่าระบบคิด'));
  elsif diff < 0 then hl := hl || jsonb_build_array(jsonb_build_object('a', '6380-' || head, 'dr', 0, 'cr', -diff, 'm', 'จ่ายน้อยกว่าระบบคิด')); end if;
  if jsonb_array_length(hl) > 0 then
    perform wh_je(head, p_date, v_no, 'จ่าย VAT (ภ.พ.30) ' || p_period
        || case when array_length(vat_group(p_ent), 1) > 1 then ' รวมโรงลูกชิ้น/ซัน/เกด' else '' end, 'vat_payment', h_id, hl);
    update vat_payments set journal_entry_id = (select id from journal_entries where source_type = 'vat_payment' and source_id = h_id limit 1) where id = h_id;
  end if;
end $function$;

grant execute on function public.vat_group(text), public.vat_bal(text, text),
  public.wh_vat_pay_group(text, text, date, numeric, text, text), public.wh_vat_unpay_group(text, text) to authenticated;
