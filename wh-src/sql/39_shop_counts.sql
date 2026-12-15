-- 39) นับของเหลือที่ร้านลาบ/ร้านก๋วยเตี๋ยว (15 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย")
-- · inv_items.shop_count: none (ไม่นับ) / daily (นับทุกวัน) / monthly (นับสิ้นเดือน) — ตั้งที่หน้าคลังกลาง เมนูสินค้า ใช้ทั้ง LS/NS
--   ค่าเริ่ม: ทุกวัน = หมวดเครื่องดื่ม (ไม่มี/มีแอลกอฮอล์) · สิ้นเดือน = บรรจุภัณฑ์ · เครื่องปรุง/ของแห้ง · เส้น ข้าวสาร ข้าวเหนียว
--             · แป้ง กันบูด · ของใช้สิ้นเปลือง · แก็ส ถ่าน · ที่เหลือ (ผัก เนื้อ น้ำแข็ง ฯลฯ) ไม่นับ
-- · shop_counts: ยอดนับต่อ ร้าน × วัน × สินค้า + ราคาทุนต่อหน่วย (เฉลี่ยของที่รับเข้าร้านนั้น ไม่รวม VAT) ณ วันนับ
-- · บัญชี: ย้าย/ซื้อเข้าร้าน ยังเป็นต้นทุนทันทีเหมือนเดิม · วันที่นับ ใบ SC-YYMMDD (source_type shop_count)
--     ปรับ = มูลค่าคงเหลือที่นับวันนี้ − มูลค่าที่นับครั้งก่อน (ต่อสินค้า) → Dr/Cr 1046 สินค้าคงเหลือที่ร้าน คู่บัญชีต้นทุนหมวดนั้น
--     นับครั้งแรก = ตั้งต้น (ลดต้นทุนวันนั้น) · วันไม่นับ = ใช้ยอดนับล่าสุด · แก้ยอดวันก่อน → ลงใบใหม่ตั้งแต่วันนั้นถึงล่าสุด
-- · ล็อกวัน: บันทึกยอดนับวันที่ร้านล็อกแล้วไม่ได้ (shop_lock_check)
-- · inv_loc_stock: ร้านลาบ/ก๋วยเตี๋ยว ของที่เคยนับ = ยอดนับล่าสุด + ของเข้า/ออกหลังวันนับ

alter table inv_items add column if not exists shop_count text not null default 'none';
do $$ begin
  alter table inv_items add constraint inv_items_shop_count_check check (shop_count in ('none', 'daily', 'monthly'));
exception when duplicate_object then null; end $$;

update inv_items set shop_count = 'daily'
  where category in ('ค่าเครื่องดื่ม(ไม่มีแอลกอฮอล์)', 'ค่าเครื่องดื่ม(มีแอลกอฮอล์)') and shop_count = 'none';
update inv_items set shop_count = 'monthly'
  where category in ('ค่าบรรจุภัณฑ์ ช้อนพลาสติก ตะเกียบ ยาง ไม้เสียบลูกชิ้น', 'ค่าเครื่องปรุง/ของแห้ง', 'ค่าเส้น ข้าวสาร ข้าวเหนียว',
                     'ค่าแป้ง กันบูด', 'ของใช้สิ้นเปลือง ทิชชู่ น้ำยาล้างจาน กระดาษความร้อน ฝอยขัดหม้อ', 'แก็ส ถ่าน')
    and shop_count = 'none';

insert into accounts(code, entity, name, account_type, normal_balance, is_active, notes)
values ('1046-LS', 'LS', 'สินค้าคงเหลือที่ร้าน (นับ) - ร้านลาบ', 'asset', 'debit', true, 'มูลค่าของเหลือที่นับที่ร้าน (ราคาทุนเฉลี่ย)'),
       ('1046-NS', 'NS', 'สินค้าคงเหลือที่ร้าน (นับ) - ร้านก๋วยเตี๋ยว', 'asset', 'debit', true, 'มูลค่าของเหลือที่นับที่ร้าน (ราคาทุนเฉลี่ย)')
on conflict (code) do nothing;

alter table journal_entries drop constraint journal_entries_source_type_check;
alter table journal_entries add constraint journal_entries_source_type_check check (source_type = any (array[
  'sales','purchase_cash','purchase_transfer','purchase_credit','received_from_ns','cash_adjustment','other','staff_advance','payroll',
  'monthly_expense','ap_payment','wh_purchase','wh_pay','wh_draw','gb_sales','gb_expense','gb_goods','gb_variable','gb_cash_diff',
  'cash_out','vat_accrual','vat_payment','gb_wage','gb_wage_pay','wage_deferred','wage_payout','ft_wage','ft_wage_pay','shop_count']));

create table if not exists shop_counts (
  id uuid primary key default gen_random_uuid(),
  location text not null references inv_locations(code) check (location in ('ls', 'ns')),
  count_date date not null,
  item_id uuid not null references inv_items(id),
  qty numeric not null check (qty >= 0),
  unit_cost numeric not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (location, count_date, item_id)
);
alter table shop_counts enable row level security;
drop policy if exists "authenticated full access" on shop_counts;
create policy "authenticated full access" on shop_counts for all to authenticated using (true) with check (true);

-- ของเข้า(+)/ออก(−) ที่ร้าน p_loc ช่วงวันที่ (p_after, p_to]
create or replace function public.shop_flow(p_loc text, p_after date, p_to date)
returns table(item_id uuid, qty numeric)
language sql stable set search_path = public as $$
  with ent as (select entity from inv_locations where code = p_loc)
  select e.item_id, sum(e.q) from (
    select m.item_id, m.qty q from inv_moves m where m.to_loc = p_loc and m.move_date > p_after and m.move_date <= p_to
    union all select m.item_id, -m.qty from inv_moves m where m.from_loc = p_loc and m.move_date > p_after and m.move_date <= p_to
    union all select p.item_id, p.qty from inv_purchases p where p.for_loc = p_loc and p.purchase_date > p_after and p.purchase_date <= p_to
    -- ร้านนี้ให้ของร้านอื่น (เอาจากร้านอื่น คิดราคาทุน) = ของออก
    union all select p.item_id, -p.qty from inv_purchases p
      where p.paid_from = 'ic' and p.paid_entity = (select entity from ent) and p.for_loc <> p_loc
        and p.purchase_date > p_after and p.purchase_date <= p_to
  ) e group by e.item_id
$$;

-- ราคาทุนเฉลี่ยต่อหน่วย (ไม่รวม VAT) ของที่รับเข้าร้าน ถึงวันที่ · ไม่เคยรับ → ราคาเฉลี่ยคลังกลาง → ราคาตั้งต้น → 0
create or replace function public.shop_unit_cost(p_loc text, p_item uuid, p_date date)
returns numeric language sql stable set search_path = public as $$
  with r as (
    select m.qty q, m.qty * m.unit_cost v from inv_moves m
      where m.to_loc = p_loc and m.item_id = p_item and m.move_date <= p_date and m.unit_cost is not null and m.qty > 0
    union all
    select p.qty, p.amount - coalesce(p.vat_amount, 0) from inv_purchases p
      where p.for_loc = p_loc and p.item_id = p_item and p.purchase_date <= p_date and p.qty > 0 and p.amount > 0
  )
  select round(coalesce(
    (select sum(v) / nullif(sum(q), 0) from r),
    (select s.avg_cost from inv_main_stock(p_item) s),
    (select start_price from inv_items where id = p_item),
    0), 4)
$$;

-- รายการนับของร้าน ณ วันที่: ทุกสินค้าที่ตั้งนับ + ที่นับวันนี้แล้ว
--   prev = นับครั้งก่อน (ก่อนวันนี้) · recv = ของเข้า−ออกหลังนับครั้งก่อนถึงวันนี้
--   (ยังไม่เคยนับ: ทุกวัน = ของวันนี้ · สิ้นเดือน = ตั้งแต่ต้นเดือน) · seen = เคยมีของเข้า/ออก/นับที่ร้านนี้
create or replace function public.shop_count_rows(p_loc text, p_date date)
returns table(item_id uuid, name text, unit text, category text, mode text, seen boolean,
              prev_date date, prev_qty numeric, recv numeric, qty numeric, unit_cost numeric)
language sql stable set search_path = public as $$
  with its as (
    select i.* from inv_items i
    where (i.is_active and i.shop_count <> 'none')
       or exists (select 1 from shop_counts c where c.location = p_loc and c.count_date = p_date and c.item_id = i.id)
  ),
  pv as (
    select distinct on (c.item_id) c.item_id, c.count_date, c.qty from shop_counts c
    where c.location = p_loc and c.count_date < p_date order by c.item_id, c.count_date desc
  ),
  td as (select c.item_id, c.qty, c.unit_cost from shop_counts c where c.location = p_loc and c.count_date = p_date),
  ev as (
    select m.item_id, m.move_date d, m.qty q from inv_moves m where m.to_loc = p_loc and m.move_date <= p_date
    union all select m.item_id, m.move_date, -m.qty from inv_moves m where m.from_loc = p_loc and m.move_date <= p_date
    union all select p.item_id, p.purchase_date, p.qty from inv_purchases p where p.for_loc = p_loc and p.purchase_date <= p_date
    union all select p.item_id, p.purchase_date, -p.qty from inv_purchases p
      where p.paid_from = 'ic' and p.paid_entity = (select entity from inv_locations where code = p_loc) and p.for_loc <> p_loc and p.purchase_date <= p_date
  )
  select i.id, i.name, i.unit, i.category, i.shop_count,
         exists (select 1 from ev where ev.item_id = i.id) or exists (select 1 from shop_counts c where c.location = p_loc and c.item_id = i.id and c.count_date <= p_date),
         pv.count_date, pv.qty,
         coalesce((select round(sum(ev.q), 3) from ev where ev.item_id = i.id and ev.d > coalesce(pv.count_date,
           case when i.shop_count = 'monthly' then date_trunc('month', p_date)::date - 1 else p_date - 1 end)), 0),
         td.qty, coalesce(td.unit_cost, shop_unit_cost(p_loc, i.id, p_date))
  from its i left join pv on pv.item_id = i.id left join td on td.item_id = i.id
$$;

-- ลงใบปรับสินค้าคงเหลือ ตั้งแต่วันที่ p_from ถึงวันนับล่าสุด (ลบใบเดิมแล้วลงใหม่)
create or replace function public.shop_count_post(p_loc text, p_from date)
returns void language plpgsql security definer set search_path = public as $$
declare ent text; d date; lines jsonb; tot numeric;
begin
  select entity into ent from inv_locations where code = p_loc;
  if ent not in ('LS', 'NS') then raise exception 'นับของเหลือได้เฉพาะร้านลาบ/ร้านก๋วยเตี๋ยว'; end if;
  delete from journal_entries where entity = ent and source_type = 'shop_count' and entry_date >= p_from;
  for d in select distinct c.count_date from shop_counts c where c.location = p_loc and c.count_date >= p_from order by 1 loop
    with cur as (
      select c.item_id, round(c.qty * c.unit_cost, 2) v from shop_counts c where c.location = p_loc and c.count_date = d
    ), prv as (
      select distinct on (c.item_id) c.item_id, round(c.qty * c.unit_cost, 2) v from shop_counts c
      where c.location = p_loc and c.count_date < d and c.item_id in (select item_id from cur)
      order by c.item_id, c.count_date desc
    ), dl as (
      select wh_cost_acc(cur.item_id, ent) acc, sum(cur.v - coalesce(prv.v, 0)) delta
      from cur left join prv on prv.item_id = cur.item_id group by 1
    )
    select coalesce(jsonb_agg(jsonb_build_object('a', acc, 'dr', greatest(-delta, 0), 'cr', greatest(delta, 0), 'm', 'ปรับตามของเหลือที่นับ')), '[]'::jsonb),
           coalesce(sum(delta), 0)
      into lines, tot from dl where round(delta, 2) <> 0;
    if jsonb_array_length(lines) = 0 then continue; end if;
    lines := lines || jsonb_build_array(jsonb_build_object('a', '1046-' || ent, 'dr', greatest(tot, 0), 'cr', greatest(-tot, 0), 'm', 'สินค้าคงเหลือที่ร้าน'));
    perform wh_je(ent, d, 'SC-' || to_char(d, 'YYMMDD'), 'นับของเหลือที่ร้าน — ปรับต้นทุนตามของคงเหลือ', 'shop_count',
                  md5('shop_count|' || p_loc || '|' || d::text)::uuid, lines);
  end loop;
end $$;

-- บันทึกยอดนับ: p_rows = [{item_id, qty}] (qty null/"" = ลบยอดนับของสินค้านั้นวันนี้) แล้วลงบัญชีใหม่ตั้งแต่วันนั้น
create or replace function public.shop_count_save(p_loc text, p_date date, p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare ent text; r jsonb; q numeric;
begin
  select entity into ent from inv_locations where code = p_loc;
  if ent is null or ent not in ('LS', 'NS') then raise exception 'นับของเหลือได้เฉพาะร้านลาบ/ร้านก๋วยเตี๋ยว'; end if;
  perform shop_lock_check(ent, p_date);
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    q := nullif(r->>'qty', '')::numeric;
    if q is null then
      delete from shop_counts where location = p_loc and count_date = p_date and item_id = (r->>'item_id')::uuid;
    else
      if q < 0 then raise exception 'ยอดนับติดลบไม่ได้'; end if;
      insert into shop_counts(location, count_date, item_id, qty, unit_cost)
        values (p_loc, p_date, (r->>'item_id')::uuid, q, shop_unit_cost(p_loc, (r->>'item_id')::uuid, p_date))
      on conflict (location, count_date, item_id) do update
        set qty = excluded.qty, unit_cost = excluded.unit_cost, updated_at = now();
    end if;
  end loop;
  perform shop_count_post(p_loc, p_date);
end $$;
grant execute on function public.shop_flow(text, date, date), public.shop_unit_cost(text, uuid, date),
  public.shop_count_rows(text, date), public.shop_count_post(text, date), public.shop_count_save(text, date, jsonb) to authenticated;

-- สต๊อกทุกที่: เพิ่มร้านลาบ/ก๋วยเตี๋ยว ของที่เคยนับ = ยอดนับล่าสุด + ของเข้า/ออกหลังวันนับ
create or replace function public.inv_loc_stock(p_date date)
returns table(item_id uuid, location text, qty numeric)
language sql stable security invoker set search_path = public as $$
  with ev as (
    select p.item_id, 'main'::text as loc, p.qty, p.purchase_date as d, false as gb_only from inv_purchases p
      where p.for_loc = 'main' and p.purchase_date <= p_date
    union all
    select p.item_id, p.for_loc, p.qty, p.purchase_date, true from inv_purchases p
      where p.for_loc in ('gbs', 'gbk') and p.purchase_date <= p_date
    union all
    select m.item_id, m.to_loc, m.qty, m.move_date,
           (coalesce(m.from_loc, '') = 'main' and m.to_loc <> 'main') from inv_moves m
      where m.to_loc is not null and m.move_date <= p_date
        and (coalesce(m.from_loc, '') <> 'main' or m.to_loc = 'main' or m.to_loc in ('gbs', 'gbk'))
    union all
    select m.item_id, m.from_loc, -m.qty, m.move_date, false from inv_moves m
      where m.from_loc is not null and m.move_date <= p_date
  ),
  gbc as (
    select distinct on (c.item_id, c.location) c.item_id, c.location, c.count_date, c.qty
    from inv_counts c
    where c.location in ('gbs', 'gbk') and c.kind = 'close' and c.count_date <= p_date
    order by c.item_id, c.location, c.count_date desc
  ),
  shc as (
    select distinct on (c.item_id, c.location) c.item_id, c.location, c.count_date, c.qty
    from shop_counts c where c.count_date <= p_date
    order by c.item_id, c.location, c.count_date desc
  ),
  calc as (
    select e.item_id, e.loc, e.qty from ev e
      where not e.gb_only
        and not exists (select 1 from gbc g where g.item_id = e.item_id and g.location = e.loc)
        and not exists (select 1 from shc s where s.item_id = e.item_id and s.location = e.loc)
    union all
    select g.item_id, g.location, g.qty from gbc g
    union all
    select e.item_id, e.loc, e.qty from ev e
      join gbc g on g.item_id = e.item_id and g.location = e.loc and e.d > g.count_date
    union all
    -- ร้านลาบ/ก๋วยเตี๋ยวที่นับแล้ว
    select s.item_id, s.location, s.qty from shc s
    union all
    select s.item_id, s.location, f.qty from shc s
      cross join lateral shop_flow(s.location, s.count_date, p_date) f where f.item_id = s.item_id
  )
  select c.item_id, c.loc, round(sum(c.qty), 3)
  from calc c group by c.item_id, c.loc
  having round(sum(c.qty), 3) <> 0
$$;
grant execute on function public.inv_loc_stock(date) to authenticated;
