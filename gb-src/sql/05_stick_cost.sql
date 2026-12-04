-- gb_05_stick_cost — ต้นทุนไม้ปิ้ง ซัน/เกด → หนี้ระหว่างร้านกับโรงลูกชิ้น (4 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:00)
-- บอสหนึ่งเลือกแบบ ข: คิดตอนปิดยอด จากไม้ที่ขายได้จริง · เริ่ม 1 ธ.ค. 2569
-- ราคา/ไม้: เนื้อปิ้ง/หมูปิ้ง = มูลค่าลูกชิ้นในบิลเสียบลูกชิ้นปิ้ง (กก. × ราคาส่งตามวันบิล) ÷ ไม้ที่ได้ ของรอบล่าสุดก่อน/วันนั้น
--           (ถ้าก่อนวันนั้นยังไม่มี ใช้รอบแรกหลังจากนั้น) · ราคาตายตัว inv_items.ic_unit_cost (โคขุน 8 บาท — ซื้อด้วยเงินกองกลาง นับเป็นของโรงงาน)
-- ใบ: ร้าน <ENT>-YYMMDD-F (gb_goods) Dr 5005-<ENT> / Cr 2103-<ENT> · FT  FS-<ENT>-YYMMDD (wh_purchase) Dr 114x-FT / Cr 4060-FT

alter table inv_items add column if not exists ic_unit_cost numeric check (ic_unit_cost is null or ic_unit_cost >= 0);
comment on column inv_items.ic_unit_cost is 'ต้นทุนต่อหน่วยตายตัว เวลาร้านในเครือขาย (เช่น โคขุน 8 บาท/ไม้) — ว่าง = คิดจากบิลเสียบลูกชิ้นปิ้ง';
update inv_items set ic_unit_cost = 8 where name = 'โคขุน' and unit = 'ไม้';

create or replace function public.gb_stick_price(p_item uuid, p_date date) returns numeric
language plpgsql stable security definer set search_path to 'public' as $$
declare it record; meat text; mv record; v numeric;
begin
  select * into it from inv_items where id = p_item;
  if not found then return null; end if;
  if it.ic_unit_cost is not null then return it.ic_unit_cost; end if;
  meat := case when it.name like '%หมู%' then 'หมู' else 'เนื้อ' end;
  select m.qty, s.id sale_id, s.sale_date into mv
    from inv_moves m join ft_sales s on s.id = m.ft_sale_id
    where m.item_id = p_item and m.kind = 'produce' and m.source = 'ft-skewer' and m.qty > 0 and not s.is_voided
    order by (m.move_date <= p_date) desc, case when m.move_date <= p_date then p_date - m.move_date else m.move_date - p_date end, m.created_at desc
    limit 1;
  if mv.sale_id is null then return null; end if;
  select sum(si.qty * coalesce((select pr.wholesale from ft_prices pr where pr.product_id = si.product_id and pr.effective_date <= mv.sale_date
                                order by pr.effective_date desc limit 1), 0))
    into v from ft_sale_items si join ft_products p on p.id = si.product_id
    where si.sale_id = mv.sale_id and p.name like meat || '%';
  if coalesce(v, 0) <= 0 then return null; end if;
  return round(v / mv.qty, 4);
end $$;

-- p_sold = {"<item_id>": ไม้ที่ขายได้, ...} (ส่ง 0/ว่าง = ลบใบ) · เรียกจากหน้าลูกชิ้นปิ้งตอนลงบัญชีวัน (postDay)
create or replace function public.gb_post_stick_cost(p_ent text, p_date date, p_sold jsonb) returns numeric
language plpgsql security definer set search_path to 'public' as $$
declare ica inv_ic_accounts%rowtype; icg inv_ic_accounts%rowtype; no_s text; no_f text;
        r record; pr numeric; amt numeric; total numeric := 0; sl jsonb := '[]'; fl jsonb := '[]'; miss text;
begin
  if p_ent not in ('GBS','GBK') then raise exception 'ใช้กับซัน/เกดเท่านั้น'; end if;
  no_s := p_ent || '-' || to_char(p_date,'YYMMDD') || '-F';
  no_f := 'FS-' || p_ent || '-' || to_char(p_date,'YYMMDD');
  delete from journal_entries where (entity = p_ent and voucher_no = no_s) or (entity = 'FT' and voucher_no = no_f);
  if p_date < '2026-12-01' or p_sold is null then return 0; end if;
  select * into ica from inv_ic_accounts where entity = p_ent and counterparty = 'FT';
  select * into icg from inv_ic_accounts where entity = 'FT' and counterparty = p_ent;
  for r in select i.id, i.name, (e.value #>> '{}')::numeric q
           from jsonb_each(p_sold) e join inv_items i on i.id = e.key::uuid
           where i.unit = 'ไม้' and (e.value #>> '{}')::numeric > 0 order by i.sort_order, i.name loop
    pr := gb_stick_price(r.id, p_date);
    if pr is null then miss := coalesce(miss || ', ', '') || r.name; continue; end if;
    amt := round(r.q * pr, 2);
    total := total + amt;
    sl := sl || jsonb_build_object('a','5005-' || p_ent,'dr',amt,'cr',0,'m',r.name || ' ' || trim_scale(r.q) || ' ไม้ × ' || trim_scale(round(pr,2)));
    fl := fl || jsonb_build_object('a','4060-FT','dr',0,'cr',amt,'m',r.name || ' ' || trim_scale(r.q) || ' ไม้');
  end loop;
  if miss is not null then raise exception 'คิดต้นทุนไม่ได้: % — ยังไม่มีบิลเสียบลูกชิ้นปิ้งที่ใส่จำนวนไม้', miss; end if;
  if total = 0 then return 0; end if;
  perform wh_je(p_ent, p_date, no_s, 'ต้นทุนลูกชิ้นปิ้ง (ไม้ที่ขายได้ ค้างจ่ายโรงลูกชิ้น)', 'gb_goods', null,
    sl || jsonb_build_array(jsonb_build_object('a',ica.pay_account,'dr',0,'cr',total,'m',null)));
  perform wh_je('FT', p_date, no_f, 'ลูกชิ้นปิ้ง' || ic_ent_name(p_ent) || 'ขายได้ (ค้างรับ)', 'wh_purchase', null,
    jsonb_build_array(jsonb_build_object('a',icg.recv_account,'dr',total,'cr',0,'m',null)) || fl);
  return total;
end $$;
revoke all on function public.gb_post_stick_cost(text, date, jsonb) from public, anon;
grant execute on function public.gb_post_stick_cost(text, date, jsonb) to authenticated;
grant execute on function public.gb_stick_price(uuid, date) to authenticated;

-- ข้อมูล: ลบไม้ปิ้งทดสอบ 11 พ.ย. (สำรองก่อน) + ยอดยกมาโรงงาน 1 ธ.ค.
create table if not exists bak_inv_moves_test_20261111 as
  select m.* from inv_moves m join inv_items i on i.id = m.item_id where m.move_date = '2026-11-11' and i.unit = 'ไม้';
delete from inv_moves m using inv_items i where i.id = m.item_id and m.move_date = '2026-11-11' and i.unit = 'ไม้';
insert into inv_moves(move_date, kind, item_id, qty, to_loc, source, note)
  select '2026-12-01', 'adjust', i.id, v.q, 'factory', 'gb-move', 'ยอดยกมา (ต้นงวด)'
  from (values ('ลูกชิ้นเนื้อปิ้ง', 437), ('ลูกชิ้นหมูปิ้ง', 364), ('โคขุน', 312)) v(n, q) join inv_items i on i.name = v.n and i.unit = 'ไม้'
  where not exists (select 1 from inv_moves x where x.item_id = i.id and x.move_date = '2026-12-01' and x.note = 'ยอดยกมา (ต้นงวด)');
