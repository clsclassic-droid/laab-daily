-- 50) แท็บ "บัญชีธนาคาร" หน้าคลังกลาง (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:54)
--   · ดูทุกบัญชีธนาคาร (1020/1021/1022-กิจการ) ที่เดียว: ยอดตามระบบ · ยอดที่จด · ส่วนต่าง · ประวัติเงินเข้า-ออก
--   · ไม่แตะการลงบัญชีเดิมเลย — ยอดตามระบบ = ยอดตั้งต้นที่บอสใส่ + บรรทัดสมุดบัญชีของบัญชีนั้นตั้งแต่วันตั้งต้น
--     (ยอดในสมุดก่อนหน้านั้นไม่ใช่ยอดจริงในธนาคาร เช่น ร้านลาบถูกปรับเป็น 0 ณ 30 พ.ย.)
--   · ยอดที่จด: บัญชีลูกค้าโอน (1020) = cash_counts.bank_close ของการ์ดยอดโอนหน้าร้าน (แก้ที่หน้าร้าน เพราะยอดนี้เติมยอดขายเงินโอน)
--               บัญชี Grab/ไทยช่วยไทย (1021/1022) = ตารางใหม่ bank_snapshots (ใส่/แก้ได้ในแท็บนี้ ไม่บังคับ)

create table if not exists bank_accounts (
  code text primary key references accounts(code),
  bank_name text,
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  open_date date,
  open_balance numeric,
  note text,
  updated_at timestamptz not null default now(),
  check ((open_date is null) = (open_balance is null))
);
alter table bank_accounts enable row level security;
drop policy if exists "authenticated full access" on bank_accounts;
create policy "authenticated full access" on bank_accounts for all to authenticated using (true) with check (true);

create table if not exists bank_snapshots (
  code text not null references accounts(code),
  snap_date date not null,
  balance numeric not null,
  note text,
  created_at timestamptz not null default now(),
  primary key (code, snap_date)
);
alter table bank_snapshots enable row level security;
drop policy if exists "authenticated full access" on bank_snapshots;
create policy "authenticated full access" on bank_snapshots for all to authenticated using (true) with check (true);

-- ทุกบัญชีธนาคารที่มีในผังบัญชี ได้แถวว่างไว้ก่อน
insert into bank_accounts(code) select code from accounts where code ~ '^102[0-9]-' on conflict do nothing;

-- กิจการของบัญชี เช่น 1021-LS → LS
create or replace function public.bank_entity(p_code text) returns text language sql immutable as $$
  select split_part(p_code, '-', 2) $$;

-- ยอดที่จดของบัญชี ณ วันหนึ่ง (1020 = การ์ดยอดโอนหน้าร้าน · อื่นๆ = bank_snapshots)
create or replace function public.bank_recorded(p_code text, p_from date, p_to date)
returns table(rec_date date, balance numeric, src text) language sql stable set search_path = public as $$
  select c.count_date, c.bank_close, 'card'::text from cash_counts c
   where p_code like '1020-%' and c.entity = bank_entity(p_code) and c.bank_close is not null
     and c.count_date between p_from and p_to
  union all
  select s.snap_date, s.balance, 'snap'::text from bank_snapshots s
   where p_code not like '1020-%' and s.code = p_code and s.snap_date between p_from and p_to
$$;

-- สรุปทุกบัญชี ณ สิ้นวัน p_to (การ์ดหน้าแรก)
create or replace function public.bank_summary(p_to date)
returns table(code text, name text, bank_name text, last4 text, note text, open_date date, open_balance numeric,
  sys_balance numeric, n_lines bigint, rec_date date, rec_balance numeric, sys_at_rec numeric)
language sql stable set search_path = public as $$
  select b.code, a.name, b.bank_name, b.last4, b.note, b.open_date, b.open_balance,
    case when b.open_date is null then null else b.open_balance + coalesce(m.amt, 0) end,
    coalesce(m.n, 0),
    r.rec_date, r.balance,
    case when b.open_date is null or r.rec_date is null then null
      else b.open_balance + coalesce((select sum(l.debit - l.credit) from journal_lines l join journal_entries e on e.id = l.entry_id
        where l.account_code = b.code and e.entry_date >= b.open_date and e.entry_date <= r.rec_date), 0) end
  from bank_accounts b join accounts a on a.code = b.code
  left join lateral (select sum(l.debit - l.credit) amt, count(*) n from journal_lines l join journal_entries e on e.id = l.entry_id
     where l.account_code = b.code and e.entry_date <= p_to and e.entry_date >= coalesce(b.open_date, date '1900-01-01')) m on true
  left join lateral (select x.rec_date, x.balance from bank_recorded(b.code, coalesce(b.open_date, date '1900-01-01'), p_to) x
     order by x.rec_date desc limit 1) r on true
  order by b.code
$$;

-- ประวัติเงินเข้า-ออกของบัญชีในช่วงวัน (ดึงทีละ 1,000 แถวด้วย .range ฝั่งเว็บ) · amt บวก = เงินเข้า
--   src_kind: 'purchase' = รายการหน้ารายจ่ายคลังกลาง · 'icpay' = จ่ายคืนหนี้ระหว่างร้าน (ใบ wh_pay ใช้ทั้งสองแบบ) → ลิงก์ "แก้" ไปถูกหน้า
drop function if exists public.bank_ledger(text, date, date);
create function public.bank_ledger(p_code text, p_from date, p_to date)
returns table(line_id uuid, entry_id uuid, entry_date date, voucher_no text, description text, source_type text, source_id uuid,
  entity text, amt numeric, created_at timestamptz, src_kind text)
language sql stable set search_path = public as $$
  select l.id, e.id, e.entry_date, e.voucher_no, e.description, e.source_type, e.source_id, e.entity, l.debit - l.credit, e.created_at,
    case when e.source_id is null then null
         when exists (select 1 from inv_purchases p where p.id = e.source_id) then 'purchase'
         when exists (select 1 from inv_ic_payments y where y.id = e.source_id) then 'icpay' end
  from journal_lines l join journal_entries e on e.id = l.entry_id
  where l.account_code = p_code and e.entry_date between p_from and p_to and (l.debit <> 0 or l.credit <> 0)
$$;

-- ยอดสะสมก่อนวัน p_date (ตั้งแต่วันตั้งต้น) — ยอดยกมาต้นเดือนของหน้าประวัติ
create or replace function public.bank_moved_before(p_code text, p_from date, p_date date)
returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(l.debit - l.credit), 0) from journal_lines l join journal_entries e on e.id = l.entry_id
  where l.account_code = p_code and e.entry_date >= p_from and e.entry_date < p_date
$$;

grant execute on function public.bank_entity(text), public.bank_recorded(text, date, date), public.bank_summary(date),
  public.bank_ledger(text, date, date), public.bank_moved_before(text, date, date) to authenticated;
