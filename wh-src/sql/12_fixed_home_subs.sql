-- 30 พ.ย. 2569 บอสหนึ่ง "แก้เลย" (รอบ 1): หน้า คชจ.คงที่ ลงบัญชีอัตโนมัติ + ค่าโฆษณา + ค่า Subscribe (รายการย่อย) + คอลัมน์บ้าน

-- 1) บัญชีใหม่: ค่าบริการรายเดือน (Subscribe) ร้านก๋วยเตี๋ยว (หมวดเดียวกับค่าเน็ต)
insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, cost_group, notes)
values ('6350-NS', 'NS', 'ค่าบริการรายเดือน (Subscribe) - ร้านก๋วยเตี๋ยว', 'expense', 'debit', true, 'waste_misc', 'iCloud, appleOne, ChatGPT ฯลฯ — กรอกรายการย่อยที่คลังกลาง เมนู คชจ.คงที่')
on conflict (code) do nothing;

-- 2) รายการ Subscribe (owner = รหัสกิจการ หรือ 'HOME') + ยอดรายเดือน
create table if not exists public.fixed_subs (
  id uuid primary key default gen_random_uuid(),
  owner text not null check (owner in ('LS','NS','FT','GBS','GBK','HOME')),
  name text not null,
  default_amount numeric not null default 0 check (default_amount >= 0),
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.fixed_sub_amounts (
  id uuid primary key default gen_random_uuid(),
  sub_id uuid not null references public.fixed_subs(id) on delete cascade,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  amount numeric not null default 0 check (amount >= 0),
  updated_at timestamptz not null default now(),
  unique (sub_id, period)
);
-- 3) ค่าใช้จ่ายคงที่ของบ้าน (ไม่ลงบัญชีกิจการไหน)
create table if not exists public.home_fixed (
  id uuid primary key default gen_random_uuid(),
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  kind text not null check (kind in ('rent','elec','water','net')),
  amount numeric not null default 0 check (amount >= 0),
  payment_method text not null default 'cash' check (payment_method in ('cash','transfer')),
  updated_at timestamptz not null default now(),
  unique (period, kind)
);
alter table public.fixed_subs enable row level security;
alter table public.fixed_sub_amounts enable row level security;
alter table public.home_fixed enable row level security;
do $$ begin
  create policy "authenticated full access" on public.fixed_subs for all to authenticated using (true) with check (true);
  create policy "authenticated full access" on public.fixed_sub_amounts for all to authenticated using (true) with check (true);
  create policy "authenticated full access" on public.home_fixed for all to authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;

insert into public.fixed_subs(owner, name, default_amount, sort_order)
select * from (values ('NS','iCloud',399,1), ('NS','appleOne',449,2), ('NS','ChatGPT',800,3), ('HOME','Netflix',518,1), ('HOME','Youtube',519,2)) v(o,n,a,s)
where not exists (select 1 from public.fixed_subs f where f.owner = v.o and f.name = v.n);

-- 4) ลงบัญชีค่าใช้จ่ายรายเดือน 1 กิจการ × 1 เดือน (สร้างใบ ME-YYMM ใหม่จากทุกแถวใน monthly_expenses)
--    เหมือนปุ่ม "ปิดยอด" หน้าร้าน (ลบใบ monthly_expense วันสิ้นเดือนแล้วลงใหม่) · สด = เงินสดร้าน · โอน = ธนาคารร้าน (ไม่มีใช้เงินสด)
--    เดือนที่ปิดยอดแล้ว (is_closed) ไม่แตะ
create or replace function public.wh_post_monthly(p_ent text, p_period text) returns void
language plpgsql security definer set search_path = public as $$
declare d_end date; ea record; v_no text; cash numeric; bank numeric; lines jsonb; v_id uuid;
begin
  if p_period !~ '^\d{4}-\d{2}$' then raise exception 'period ผิดรูปแบบ'; end if;
  if exists (select 1 from monthly_expenses where entity = p_ent and period = p_period and is_closed) then return; end if;
  select * into ea from inv_entity_accounts where entity = p_ent;
  if not found then raise exception 'ไม่รู้จักกิจการ %', p_ent; end if;
  d_end := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date;
  v_no := 'ME-' || right((extract(year from d_end)::int + 543)::text, 2) || to_char(d_end, 'MM');
  update monthly_expenses set journal_entry_id = null where entity = p_ent and period = p_period;
  delete from journal_entries where entity = p_ent and entry_date = d_end and source_type = 'monthly_expense';
  select coalesce(sum(amount) filter (where payment_method = 'cash' or (payment_method <> 'cash' and ea.bank_account is null)), 0),
         coalesce(sum(amount) filter (where payment_method <> 'cash' and ea.bank_account is not null), 0)
    into cash, bank from monthly_expenses where entity = p_ent and period = p_period and amount > 0;
  if cash + bank = 0 then return; end if;
  select jsonb_agg(jsonb_build_object('a', account_code, 'dr', amount, 'cr', 0, 'm', null) order by account_code) into lines
    from monthly_expenses where entity = p_ent and period = p_period and amount > 0;
  if cash > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', ea.cash_account, 'dr', 0, 'cr', cash, 'm', null)); end if;
  if bank > 0 then lines := lines || jsonb_build_array(jsonb_build_object('a', ea.bank_account, 'dr', 0, 'cr', bank, 'm', null)); end if;
  perform wh_je(p_ent, d_end, v_no, 'ค่าใช้จ่ายรายเดือน ' || p_period, 'monthly_expense', null, lines);
  select id into v_id from journal_entries where entity = p_ent and entry_date = d_end and source_type = 'monthly_expense' order by created_at desc limit 1;
  update monthly_expenses set journal_entry_id = v_id where entity = p_ent and period = p_period;
end $$;
revoke execute on function public.wh_post_monthly(text, text) from public, anon;
grant execute on function public.wh_post_monthly(text, text) to authenticated;
