-- 73 · ขายของจากคลังกลาง (30 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:17)
--   แถวขาย = inv_moves kind 'sale' (from main, to ว่าง) · amount = ยอดขายรวม VAT · sale_to = เงินเข้าไหน: pool (กองกลาง) / LS NS FT GBK (บัญชีร้าน) / ME (บัญชีส่วนตัว)
--   กิจการใหม่ในสมุดบัญชี 'WH' = คลังกลาง: เงิน 3020 / ขาย 4010 + VAT ขาย 2200 · ต้นทุน 5010 + VAT ซื้อ 1150 / ทุน 3010
--   โอนเข้าบัญชีร้าน → ใบ wh_sale_in ของร้านนั้น: 1020 / 3010 (เงินกองกลางเข้าบัญชีร้าน ไม่ใช่ยอดขายของร้าน)
--   VAT ยื่นรวมกับชื่อร้านก๋วยเตี๋ยว (vat_group) · ตอนจ่าย ภ.พ.30 ส่วนของคลังกลางลงเป็นเงินกองกลาง ไม่ตั้งหนี้ระหว่างร้าน
alter table public.accounts drop constraint accounts_entity_check;
alter table public.accounts add constraint accounts_entity_check check (entity = any (array['LS','NS','FT','GB','GBS','GBK','WH']));
alter table public.journal_entries drop constraint journal_entries_entity_check;
alter table public.journal_entries add constraint journal_entries_entity_check check (entity = any (array['LS','NS','FT','GB','GBS','GBK','WH']));
alter table public.vat_payments drop constraint vat_payments_entity_check;
alter table public.vat_payments add constraint vat_payments_entity_check check (entity = any (array['LS','NS','FT','GBS','GBK','WH']));
alter table public.journal_entries drop constraint journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check check (source_type = any (array['sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other','staff_advance','payroll','monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw','gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff','cash_out','vat_accrual','vat_payment','gb_wage','gb_wage_pay','wage_deferred','wage_payout','ft_wage','ft_wage_pay','shop_count','wage_ic','gb_tr_ft','gb_bank_out','gb_bank_adj','bank_move','monthly_pay','wh_sale','wh_sale_in']));

insert into public.accounts(code, name, entity, account_type, normal_balance, cost_group, notes) values
  ('1150-WH', 'ภาษีซื้อ (VAT ซื้อ) - คลังกลาง', 'WH', 'asset', 'debit', null, 'VAT ซื้อของของที่ขายจากคลังกลาง'),
  ('2200-WH', 'ภาษีขาย (VAT ขาย) - คลังกลาง', 'WH', 'liability', 'credit', null, 'ยื่นรวมกับชื่อร้านก๋วยเตี๋ยว'),
  ('3010-WH', 'ทุนเจ้าของ - คลังกลาง', 'WH', 'equity', 'credit', null, 'มูลค่าของในคลังที่กองกลางซื้อ'),
  ('3020-WH', 'เงินขายเข้ากองกลาง/บัญชีร้าน/ส่วนตัว - คลังกลาง', 'WH', 'equity', 'debit', null, null),
  ('4010-WH', 'รายได้ขาย - คลังกลาง', 'WH', 'revenue', 'credit', null, 'ปุ่ม "ขาย" หน้าสต๊อก'),
  ('5010-WH', 'ต้นทุนของที่ขาย - คลังกลาง', 'WH', 'expense', 'debit', 'food', 'ราคาเฉลี่ยคลังกลาง');

alter table public.inv_moves add column sale_to text, add column customer text,
  add column personal_bank_id uuid references public.personal_banks(id);
create index inv_moves_personal_bank_idx on public.inv_moves(personal_bank_id) where personal_bank_id is not null;
alter table public.inv_moves drop constraint inv_moves_kind_check;
alter table public.inv_moves add constraint inv_moves_kind_check check (kind = any (array['purchase','draw','transfer','return','produce','adjust','use','waste','sale']));
alter table public.inv_moves add constraint inv_moves_sale_check check (case when kind = 'sale'
  then from_loc is not distinct from 'main' and to_loc is null and qty > 0 and coalesce(amount, 0) > 0 and coalesce(sale_to, '') = any (array['pool','LS','NS','FT','GBK','ME'])
       and (personal_bank_id is null or sale_to = 'ME')
  else sale_to is null and personal_bank_id is null end);

create or replace function public.wh_post_sale(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare m record; it record; ea record; cost numeric; vin numeric; vout numeric; dsc text; no text;
begin
  select * into m from inv_moves where id = p_id and kind = 'sale';
  if not found then return; end if;
  select * into it from inv_items where id = m.item_id;
  cost := round(m.qty * coalesce(m.unit_cost, 0), 2); vin := round(m.qty * coalesce(m.unit_vat, 0), 2);
  vout := round(m.amount * 7 / 107, 2);
  dsc := 'ขายจากคลังกลาง ' || it.name || ' ' || trim_scale(m.qty)::text || ' ' || coalesce(it.unit, '') || coalesce(' · ' || nullif(btrim(m.customer), ''), '');
  no := 'WS-' || to_char(m.move_date, 'YYMMDD') || '-' || upper(left(replace(p_id::text, '-', ''), 8));
  perform wh_je('WH', m.move_date, no, dsc, 'wh_sale', p_id, jsonb_build_array(
    jsonb_build_object('a', '3020-WH', 'dr', m.amount, 'cr', 0, 'm', case m.sale_to when 'pool' then 'เงินสดเข้ากองกลาง' when 'ME' then 'โอนเข้าบัญชีส่วนตัว' else 'โอนเข้าบัญชี 1020-' || m.sale_to end),
    jsonb_build_object('a', '4010-WH', 'dr', 0, 'cr', round(m.amount, 2) - vout, 'm', it.name),
    jsonb_build_object('a', '2200-WH', 'dr', 0, 'cr', vout, 'm', null),
    jsonb_build_object('a', '5010-WH', 'dr', cost, 'cr', 0, 'm', it.name),
    jsonb_build_object('a', '1150-WH', 'dr', vin, 'cr', 0, 'm', null),
    jsonb_build_object('a', '3010-WH', 'dr', 0, 'cr', cost + vin, 'm', null)));
  if m.sale_to not in ('pool', 'ME') then
    select * into ea from inv_entity_accounts where entity = m.sale_to;
    if ea.bank_account is null then raise exception 'ไม่พบบัญชีธนาคารของ %', m.sale_to; end if;
    perform wh_je(m.sale_to, m.move_date, no, dsc || ' (เงินของคลังกลาง โอนเข้าบัญชีนี้)', 'wh_sale_in', p_id, jsonb_build_array(
      jsonb_build_object('a', ea.bank_account, 'dr', m.amount, 'cr', 0, 'm', null),
      jsonb_build_object('a', ea.equity_account, 'dr', 0, 'cr', m.amount, 'm', 'เงินขายของคลังกลาง')));
  end if;
end $function$;
revoke all on function public.wh_post_sale(uuid) from public, anon, authenticated;

create or replace function public.vat_group(p_ent text) returns text[] language sql immutable
as $function$ select case when p_ent = 'LS' then array['LS'] else array['NS', 'FT', 'GBS', 'GBK', 'WH'] end $function$;

do $do$
declare r record; d text; n text;
begin
  for r in select * from (values
    ('wh_post_move(uuid)', $x$and source_type = 'wh_draw';$x$, $x$and source_type in ('wh_draw', 'wh_sale', 'wh_sale_in');$x$),
    ('wh_post_move(uuid)', $x$  if m.from_loc = 'main' and m.to_loc is not null then loc$x$, $x$  if m.kind = 'sale' then perform wh_post_sale(p_id); return; end if;
  if m.from_loc = 'main' and m.to_loc is not null then loc$x$),
    ('inv_move_lock_guard()', $x$new.unit_cost, new.unit_vat)$x$, $x$new.unit_cost, new.unit_vat, new.amount, new.sale_to)$x$),
    ('inv_move_lock_guard()', $x$old.unit_cost, old.unit_vat)$x$, $x$old.unit_cost, old.unit_vat, old.amount, old.sale_to)$x$),
    ('inv_move_lock_guard()', $x$where code = old.to_loc), old.move_date);$x$, $x$where code = old.to_loc), old.move_date);
    perform shop_lock_check(old.sale_to, old.move_date);$x$),
    ('inv_move_lock_guard()', $x$where code = new.to_loc), new.move_date);$x$, $x$where code = new.to_loc), new.move_date);
    perform shop_lock_check(new.sale_to, new.move_date);$x$),
    ('inv_item_usage(uuid)', $x$when 'produce' then 'ผลิต'$x$, $x$when 'produce' then 'ผลิต' when 'sale' then 'ขาย'$x$),
    ('wh_vat_status(text)', $x$('GBS'), ('GBK')) x(ent)$x$, $x$('GBS'), ('GBK'), ('WH')) x(ent)$x$),
    ('wh_vat_pay_group(text,text,date,numeric,text,text)', $x$      hl := lines;
    else$x$, $x$      hl := lines;
    elsif m = 'WH' then
      if b.ob = 0 and cin = 0 then continue; end if;
      if part > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', '3010-WH', 'dr', 0, 'cr', part, 'm', ic_ent_name(head) || 'จ่าย VAT แทน')); end if;
      insert into vat_payments(entity, period, pay_date, amount, payment_method, note, paid_by)
        values (m, p_period, p_date, part, coalesce(p_method, 'cash'), 'ยื่นรวมกับ' || ic_ent_name(head), head) returning id into v_id;
      perform wh_je(m, p_date, v_no, 'จ่าย VAT (ภ.พ.30) ' || p_period || ' ยื่นรวมกับ' || ic_ent_name(head), 'vat_payment', v_id, lines);
      update vat_payments set journal_entry_id = (select id from journal_entries where source_type = 'vat_payment' and source_id = v_id limit 1) where id = v_id;
      if part > 0 then hl := hl || jsonb_build_array(jsonb_build_object('a', '3020-' || head, 'dr', part, 'cr', 0, 'm', 'จ่าย VAT แทนคลังกลาง')); end if;
    else$x$),
    ('wh_vat_pay_group(text,text,date,numeric,text,text)', $x$ รวมโรงลูกชิ้น/ซัน/เกด'$x$, $x$ รวมโรงลูกชิ้น/ซัน/เกด/คลังกลาง'$x$),
    ('bank_ledger(text,date,date)', $x$when e.source_type = 'bank_move' then 'bankmove'$x$, $x$when e.source_type = 'bank_move' then 'bankmove'
         when e.source_type = 'wh_sale_in' then 'whsale'$x$),
    ('pbank_lines(uuid,date,date)', $x$  union all
  select c.id, c.count_date$x$, $x$  union all
  select s.id, s.move_date, 'ขายจากคลังกลาง ' || i.name || ' ' || trim_scale(s.qty)::text || ' ' || coalesce(i.unit, '') || coalesce(' · ' || s.customer, ''),
    'whsale'::text, s.id, null::text, s.amount, s.created_at
  from inv_moves s join inv_items i on i.id = s.item_id
  where s.kind = 'sale' and s.personal_bank_id = p_id and s.move_date between p_from and p_to
  union all
  select c.id, c.count_date$x$)
  ) v(fn, a, b) loop
    d := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    n := replace(d, r.a, r.b);
    if n = d then raise exception 'ไม่พบจุดแก้ใน % : %', r.fn, left(r.a, 60); end if;
    execute n;
  end loop;
end $do$;
