-- 40) ทำของ (16 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย")
--   เช่น แม่อ้อยทำโอเลี้ยง/เก๊กฮวย/กระเจี๊ยบ ให้ร้านก๋วยเตี๋ยว โดยใช้น้ำตาล เกลือ น้ำดื่ม จากคลังกลาง
-- · inv_makes = หัวรายการ (วันที่ · สินค้าที่ทำ · จำนวนที่ได้ · เก็บไว้ที่ · คนทำ · หมายเหตุ)
-- · ของจริงเก็บเป็น inv_moves ที่ผูก make_id (source 'make') เพื่อให้สต๊อก/ประวัติ/นับของเหลือใช้ได้เลย
--     1) วัตถุดิบ: kind 'use' main → (ไม่มีปลายทาง) ราคาเฉลี่ยคลังกลาง (ไม่ลงบัญชี — ยังไม่เป็นต้นทุนร้านไหน)
--     2) สินค้าที่ได้: kind 'produce' (ไม่มีต้นทาง) → main ราคาทุน/หน่วย = มูลค่าวัตถุดิบรวม ÷ จำนวนที่ได้ (VAT แยกแบบเดียวกัน)
--     3) ถ้าเก็บไว้ที่ร้าน: kind 'draw' main → ร้าน (เหมือนย้ายของ — เป็นต้นทุนร้านนั้นตามราคาเฉลี่ย ลงบัญชี wh_draw เดิม)
-- · แก้ = ลบ moves เดิมของรายการนี้ (ย้ายร้าน → ผลิต → วัตถุดิบ) แล้วลงใหม่ · ลบ = ลบ moves แล้วลบหัว
--   (trigger เดิมกันคลังกลางติดลบ / ของไม่พอ / วันที่ร้านล็อกแล้ว ทำงานตามปกติ)

create table if not exists inv_makes (
  id uuid primary key default gen_random_uuid(),
  make_date date not null,
  item_id uuid not null references inv_items(id),
  qty numeric not null check (qty > 0),
  to_loc text not null references inv_locations(code),
  maker text,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table inv_makes enable row level security;
drop policy if exists "authenticated full access" on inv_makes;
create policy "authenticated full access" on inv_makes for all to authenticated using (true) with check (true);
create index if not exists inv_makes_date on inv_makes(make_date);
create index if not exists inv_makes_item on inv_makes(item_id, make_date);

alter table inv_moves add column if not exists make_id uuid references inv_makes(id);
create index if not exists inv_moves_make on inv_moves(make_id) where make_id is not null;

-- ราคาทุนตอนย้าย: เดิมใช้ราคาเฉลี่ยคลังกลางเสมอ · ยกเว้น "ทำของแล้วเก็บไว้ที่ร้าน" ใช้ราคาทุนของที่ทำครั้งนี้ตรงๆ
--   (ไม่ปนกับของเดิมในคลังกลาง เช่น โอเลี้ยงที่เคยลงเป็นซื้อขวดละ 20) — ยังเช็คของไม่พอเหมือนเดิม
create or replace function public.wh_move_cost()
returns trigger language plpgsql set search_path = public as $$
declare b record; nm text;
begin
  if coalesce(new.from_loc,'') <> 'main' and coalesce(new.to_loc,'') <> 'main' then return new; end if;
  if new.from_loc is null then
    new.unit_cost := coalesce(new.unit_cost,0); new.unit_vat := coalesce(new.unit_vat,0); return new;
  end if;
  select * into b from wh_main_bal(new.item_id, new.id);
  if new.from_loc = 'main' then
    if b.qty < new.qty then
      select name into nm from inv_items where id = new.item_id;
      raise exception 'ของในคลังกลางไม่พอ: % เหลือ % แต่จะเบิก %', nm, round(b.qty,3), new.qty;
    end if;
  end if;
  if new.make_id is not null and new.kind = 'draw' and new.unit_cost is not null then
    new.unit_vat := coalesce(new.unit_vat,0); return new;
  end if;
  if b.qty > 0 then
    new.unit_cost := round(b.val / b.qty, 4); new.unit_vat := round(b.vat / b.qty, 4);
  else
    new.unit_cost := coalesce(new.unit_cost,0); new.unit_vat := coalesce(new.unit_vat,0);
  end if;
  return new;
end $$;

-- ลบ moves ของรายการทำของ (ลำดับ: ย้ายไปร้าน → ผลิต → วัตถุดิบ เพื่อไม่ให้คลังกลางติดลบระหว่างทาง)
create or replace function public.wh_make_clear(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from inv_moves where make_id = p_id and kind = 'draw';
  delete from inv_moves where make_id = p_id and kind = 'produce';
  delete from inv_moves where make_id = p_id;
end $$;

-- บันทึก (ใหม่/แก้): p = {id?, date, item_id, qty, to_loc, maker, note, inputs: [{item_id, qty}]}
create or replace function public.wh_make_save(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare mid uuid := nullif(p->>'id', '')::uuid; d date := (p->>'date')::date; prod uuid := (p->>'item_id')::uuid;
        q numeric := nullif(p->>'qty', '')::numeric; loc text := coalesce(nullif(p->>'to_loc', ''), 'main');
        r jsonb; iq numeric; tv numeric; tt numeric; nm text;
begin
  if d is null or prod is null then raise exception 'ใส่วันที่และสินค้าที่ทำ'; end if;
  if q is null or q <= 0 then raise exception 'ใส่จำนวนที่ทำได้'; end if;
  if not exists (select 1 from inv_locations where code = loc) then raise exception 'ที่เก็บไม่ถูกต้อง'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'inputs', '[]'::jsonb)) x where (x->>'item_id')::uuid = prod) then
    raise exception 'วัตถุดิบต้องไม่ใช่สินค้าที่ทำ';
  end if;
  if mid is null then
    insert into inv_makes(make_date, item_id, qty, to_loc, maker, note)
      values (d, prod, q, loc, nullif(trim(p->>'maker'), ''), nullif(trim(p->>'note'), '')) returning id into mid;
  else
    if not exists (select 1 from inv_makes where id = mid) then raise exception 'ไม่พบรายการทำของนี้ (อาจถูกลบไปแล้ว)'; end if;
    perform wh_make_clear(mid);
    update inv_makes set make_date = d, item_id = prod, qty = q, to_loc = loc, maker = nullif(trim(p->>'maker'), ''),
      note = nullif(trim(p->>'note'), ''), updated_at = now() where id = mid;
  end if;
  select name into nm from inv_items where id = prod;
  -- 1) วัตถุดิบ (รวมสินค้าเดียวกันที่ใส่ซ้ำ)
  for r in select jsonb_build_object('item_id', x->>'item_id', 'qty', sum(nullif(x->>'qty', '')::numeric))
           from jsonb_array_elements(coalesce(p->'inputs', '[]'::jsonb)) x
           where nullif(x->>'item_id', '') is not null group by x->>'item_id' loop
    iq := (r->>'qty')::numeric;
    if iq is null or iq = 0 then continue; end if;
    if iq < 0 then raise exception 'จำนวนวัตถุดิบติดลบไม่ได้'; end if;
    insert into inv_moves(move_date, kind, item_id, qty, from_loc, to_loc, source, make_id, note)
      values (d, 'use', (r->>'item_id')::uuid, iq, 'main', null, 'make', mid, 'ใช้ทำ' || nm);
  end loop;
  -- 2) สินค้าที่ได้ เข้าคลังกลาง ราคาทุน = มูลค่าวัตถุดิบ ÷ จำนวน
  select coalesce(sum(m.qty * coalesce(m.unit_cost, 0)), 0), coalesce(sum(m.qty * coalesce(m.unit_vat, 0)), 0) into tv, tt
    from inv_moves m where m.make_id = mid and m.kind = 'use';
  insert into inv_moves(move_date, kind, item_id, qty, from_loc, to_loc, source, make_id, unit_cost, unit_vat, note)
    values (d, 'produce', prod, q, null, 'main', 'make', mid, round(tv / q, 4), round(tt / q, 4),
            'ทำเอง' || coalesce(' โดย' || nullif(trim(p->>'maker'), ''), ''));
  -- 3) เก็บไว้ที่ร้าน = ย้ายไปร้านทันที
  if loc <> 'main' then
    insert into inv_moves(move_date, kind, item_id, qty, from_loc, to_loc, source, make_id, unit_cost, unit_vat, note)
      values (d, 'draw', prod, q, 'main', loc, 'make', mid, round(tv / q, 4), round(tt / q, 4), 'ทำเอง');
  end if;
  return mid;
end $$;

create or replace function public.wh_make_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform wh_make_clear(p_id);
  delete from inv_makes where id = p_id;
end $$;

grant execute on function public.wh_make_save(jsonb), public.wh_make_delete(uuid), public.wh_make_clear(uuid) to authenticated;
