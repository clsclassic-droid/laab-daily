-- 55) บัญชีส่วนตัว — ติดตามยอดคงเหลือ (20 ธ.ค. 2569 บอสหนึ่ง เลือก ข · "แก้เลย" 23:16)
--   · มีหลายบัญชี (บอสเพิ่มเองในแท็บบัญชีธนาคาร) · เริ่มนับ 1 ธ.ค. 2569 (ยอดตั้งต้นใส่เอง)
--   · ไม่ใช่บัญชีของร้านไหน → ไม่ลงใบบัญชี ไม่กระทบกำไร/งบของร้าน ใช้ดูยอดอย่างเดียว
--   · เงินออกอัตโนมัติ: หน้ารายจ่ายคลังกลาง "โอนจากบัญชีส่วนตัว" + เลือกบัญชี (inv_purchases.personal_bank_id)
--   · เงินเข้าอัตโนมัติ: ถอนเงินธนาคารร้านออก แล้วเลือกเงินไปบัญชีส่วนตัว (cash_counts.bank_out_to · ว่าง = เงินสดเข้ากองกลาง)
--   · รายการอื่น บอสลงเอง (personal_bank_moves บวก = เข้า ลบ = ออก) · ยอดที่จด personal_bank_snaps
--   · ตรวจแล้ว 20 ธ.ค.: ยังไม่มีรายการโอนจากบัญชีส่วนตัว และยังไม่มีการถอนออก (bank_out) → ไม่ต้องแก้ย้อนหลัง

create table if not exists personal_banks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  bank_name text,
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  open_date date,
  open_balance numeric,
  note text,
  sort int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((open_date is null) = (open_balance is null))
);
create table if not exists personal_bank_moves (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references personal_banks(id) on delete restrict,
  move_date date not null,
  amount numeric not null check (amount <> 0),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists personal_bank_moves_bank_date on personal_bank_moves(bank_id, move_date);
create table if not exists personal_bank_snaps (
  bank_id uuid not null references personal_banks(id) on delete cascade,
  snap_date date not null,
  balance numeric not null,
  note text,
  created_at timestamptz not null default now(),
  primary key (bank_id, snap_date)
);
do $$ declare t text; begin
  foreach t in array array['personal_banks','personal_bank_moves','personal_bank_snaps'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "authenticated full access" on %I', t);
    execute format('create policy "authenticated full access" on %I for all to authenticated using (true) with check (true)', t);
  end loop; end $$;

alter table inv_purchases add column if not exists personal_bank_id uuid references personal_banks(id) on delete restrict;
alter table inv_purchases drop constraint if exists inv_purchases_personal_bank_chk;
alter table inv_purchases add constraint inv_purchases_personal_bank_chk
  check (personal_bank_id is null or (paid_from = 'transfer' and paid_entity is null));
create index if not exists inv_purchases_personal_bank on inv_purchases(personal_bank_id) where personal_bank_id is not null;

alter table cash_counts add column if not exists bank_out_to uuid references personal_banks(id) on delete restrict;

-- รายการเข้า-ออกของบัญชีส่วนตัวในช่วงวัน · amt บวก = เงินเข้า
--   src_kind: purchase (แก้ที่หน้ารายจ่าย) · shop (ถอนจากบัญชีร้าน แก้ที่หน้าร้าน) · manual (ลงเองในแท็บนี้ ลบได้)
create or replace function public.pbank_lines(p_id uuid, p_from date, p_to date)
returns table(line_id uuid, entry_date date, description text, src_kind text, source_id uuid, entity text, amt numeric, created_at timestamptz)
language sql stable set search_path = public as $$
  select p.id, p.purchase_date,
    'ซื้อ ' || i.name || ' ' || trim_scale(p.qty)::text || ' ' || coalesce(i.unit, '') || coalesce(' · ' || p.vendor_name, ''),
    'purchase'::text, p.id, null::text, -p.amount, p.created_at
  from inv_purchases p join inv_items i on i.id = p.item_id
  where p.personal_bank_id = p_id and p.purchase_date between p_from and p_to
  union all
  select c.id, c.count_date, 'ถอนเงินจากบัญชีร้าน', 'shop'::text, c.id, c.entity, c.bank_out, c.created_at
  from cash_counts c where c.bank_out_to = p_id and coalesce(c.bank_out, 0) <> 0 and c.count_date between p_from and p_to
  union all
  select m.id, m.move_date, coalesce(nullif(btrim(m.note), ''), case when m.amount > 0 then 'เงินเข้า' else 'เงินออก' end),
    'manual'::text, m.id, null::text, m.amount, m.created_at
  from personal_bank_moves m where m.bank_id = p_id and m.move_date between p_from and p_to
$$;

create or replace function public.pbank_moved_before(p_id uuid, p_from date, p_date date)
returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(amt), 0) from pbank_lines(p_id, p_from, p_date - 1) $$;

create or replace function public.pbank_recorded(p_id uuid, p_from date, p_to date)
returns table(rec_date date, balance numeric, src text) language sql stable set search_path = public as $$
  select s.snap_date, s.balance, 'snap'::text from personal_bank_snaps s where s.bank_id = p_id and s.snap_date between p_from and p_to $$;

-- สรุปทุกบัญชีส่วนตัว ณ สิ้นวัน p_to (หน้าตาเหมือน bank_summary)
create or replace function public.pbank_summary(p_to date)
returns table(id uuid, name text, bank_name text, last4 text, note text, open_date date, open_balance numeric, sort int, is_active boolean,
  sys_balance numeric, n_lines bigint, rec_date date, rec_balance numeric, sys_at_rec numeric)
language sql stable set search_path = public as $$
  select b.id, b.name, b.bank_name, b.last4, b.note, b.open_date, b.open_balance, b.sort, b.is_active,
    case when b.open_date is null then null else b.open_balance + coalesce(m.amt, 0) end,
    coalesce(m.n, 0), r.rec_date, r.balance,
    case when b.open_date is null or r.rec_date is null then null
      else b.open_balance + coalesce((select sum(x.amt) from pbank_lines(b.id, b.open_date, r.rec_date) x), 0) end
  from personal_banks b
  left join lateral (select sum(x.amt) amt, count(*) n from pbank_lines(b.id, coalesce(b.open_date, date '1900-01-01'), p_to) x) m on true
  left join lateral (select s.snap_date rec_date, s.balance from personal_bank_snaps s
     where s.bank_id = b.id and s.snap_date >= coalesce(b.open_date, date '1900-01-01') and s.snap_date <= p_to
     order by s.snap_date desc limit 1) r on true
  order by b.sort, b.created_at
$$;

grant execute on function public.pbank_lines(uuid, date, date), public.pbank_moved_before(uuid, date, date),
  public.pbank_recorded(uuid, date, date), public.pbank_summary(date) to authenticated;
