-- wh_20_ft_ic — ลูกชิ้นโรงลูกชิ้น (FT) ส่งร้านในเครือ → หนี้ระหว่างร้าน คิดราคาส่ง (3 ธ.ค. 2569)
-- บอสหนึ่ง: ร้านก๋วยเตี๋ยว (ดาวเทียม + ส.1), ซัน, เกด คิดราคาส่ง (ft_prices.wholesale ตามวันที่) ตั้งหนี้ระหว่างร้าน เริ่ม 1 ธ.ค. 2569
-- ไม่รวม "เสียบลูกชิ้นปิ้ง" (internal_entity GB = แปลงลูกชิ้นเป็นไม้ในโรงงานเอง)
-- หน้า FT กรอกเหมือนเดิม (ราคา 0) · ฐานข้อมูลคิดมูลค่าเองแล้วลงใบ:
--   FI- (FT)     Dr 114x-FT ลูกหนี้ร้านนั้น / Cr 4060-FT รายได้ขายลูกชิ้นให้ร้านในเครือ
--   FP- (ร้าน)   Dr ต้นทุนลูกชิ้น / Cr 2103-<ร้าน> เจ้าหนี้โรงลูกชิ้น
-- source_type 'wh_purchase' (หน้ารายวัน/GB/FT ไม่ลบทับ และโชว์ในการ์ดคลังกลางของร้านอัตโนมัติ) · source_id = ft_sales.id

insert into accounts(code, entity, name, account_type, normal_balance, cost_group) values
  ('4060-FT',  'FT',  'รายได้ขายลูกชิ้นให้ร้านในเครือ (ราคาส่ง) - โรงลูกชิ้น', 'revenue', 'credit', null),
  ('5090-NS',  'NS',  'ต้นทุนลูกชิ้น (จากโรงลูกชิ้น) - ร้านก๋วยเตี๋ยว',        'expense', 'debit',  'food'),
  ('5005-GBS', 'GBS', 'ต้นทุนลูกชิ้น (จากโรงลูกชิ้น) - ลูกชิ้นปิ้งซัน',       'expense', 'debit',  'food'),
  ('5005-GBK', 'GBK', 'ต้นทุนลูกชิ้น (จากโรงลูกชิ้น) - ลูกชิ้นปิ้งเกด',       'expense', 'debit',  'food')
on conflict (code) do nothing;

create or replace function public.ft_ic_cost_acc(p_ent text) returns text language sql immutable as $$
  select case p_ent when 'NS' then '5090-NS' when 'GBS' then '5005-GBS' when 'GBK' then '5005-GBK' end $$;

create or replace function public.ft_post_ic(p_sale uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare s record; e text; v numeric; ica inv_ic_accounts%rowtype; icg inv_ic_accounts%rowtype;
        no6 text; dsc text; dr_side boolean; amt numeric;
begin
  delete from journal_entries where source_id = p_sale and source_type = 'wh_purchase' and voucher_no ~ '^F[IP]-';
  select s0.*, c.internal_entity ent, c.name cust into s
    from ft_sales s0 join ft_customers c on c.id = s0.customer_id where s0.id = p_sale;
  if not found or s.is_voided or s.is_history or s.kind <> 'internal' or s.sale_date < '2026-12-01' then return; end if;
  e := s.ent;
  if e is null or e not in ('NS','GBS','GBK') then return; end if;
  select round(coalesce(sum(i.qty * coalesce((select pr.wholesale from ft_prices pr
                where pr.product_id = i.product_id and pr.effective_date <= s.sale_date
                order by pr.effective_date desc limit 1),0)),0),2)
    into v from ft_sale_items i where i.sale_id = p_sale;
  if v = 0 then return; end if;
  select * into ica from inv_ic_accounts where entity = e and counterparty = 'FT';
  select * into icg from inv_ic_accounts where entity = 'FT' and counterparty = e;
  if ica.entity is null or icg.entity is null then raise exception 'ไม่มีบัญชีหนี้ระหว่างร้าน % ↔ FT', e; end if;
  no6 := to_char(s.sale_date,'YYMMDD') || '-' || upper(left(replace(p_sale::text,'-',''),8));
  dsc := (select string_agg(p.name || ' ' || trim_scale(i.qty)::text || ' ' || coalesce(p.unit,''), ', ' order by i.line_no)
            from ft_sale_items i join ft_products p on p.id = i.product_id where i.sale_id = p_sale);
  dr_side := v > 0; amt := abs(v);   -- ติดลบ = คืนของ → กลับข้าง
  perform wh_je('FT', s.sale_date, 'FI-' || no6,
    case when dr_side then 'ลูกชิ้นส่ง' else 'รับคืนลูกชิ้นจาก' end || s.cust || ' (ราคาส่ง ค้างรับ): ' || dsc,
    'wh_purchase', p_sale, jsonb_build_array(
      jsonb_build_object('a',icg.recv_account,'dr',case when dr_side then amt else 0 end,'cr',case when dr_side then 0 else amt end,'m',null),
      jsonb_build_object('a','4060-FT','dr',case when dr_side then 0 else amt end,'cr',case when dr_side then amt else 0 end,'m',s.cust)));
  perform wh_je(e, s.sale_date, 'FP-' || no6,
    case when dr_side then 'ลูกชิ้นจากโรงลูกชิ้น' else 'คืนลูกชิ้นโรงลูกชิ้น' end
      || case when e = 'NS' then ' (' || s.cust || ')' else '' end || ' (ราคาส่ง ค้างจ่าย): ' || dsc,
    'wh_purchase', p_sale, jsonb_build_array(
      jsonb_build_object('a',ft_ic_cost_acc(e),'dr',case when dr_side then amt else 0 end,'cr',case when dr_side then 0 else amt end,'m','ลูกชิ้น'),
      jsonb_build_object('a',ica.pay_account,'dr',case when dr_side then 0 else amt end,'cr',case when dr_side then amt else 0 end,'m',null)));
end $function$;

create or replace function public.ft_ic_trg_items() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op in ('INSERT','UPDATE') then perform ft_post_ic(new.sale_id); end if;
  if tg_op in ('DELETE','UPDATE') and (tg_op = 'DELETE' or old.sale_id <> new.sale_id) then perform ft_post_ic(old.sale_id); end if;
  return null;
end $$;

create or replace function public.ft_ic_trg_sales() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'DELETE' then
    delete from journal_entries where source_id = old.id and source_type = 'wh_purchase' and voucher_no ~ '^F[IP]-';
  else perform ft_post_ic(new.id); end if;
  return null;
end $$;

drop trigger if exists ft_ic_items on ft_sale_items;
create trigger ft_ic_items after insert or update or delete on ft_sale_items
  for each row execute function ft_ic_trg_items();
drop trigger if exists ft_ic_sales on ft_sales;
create trigger ft_ic_sales after update of sale_date, customer_id, kind, is_voided, is_history or delete on ft_sales
  for each row execute function ft_ic_trg_sales();

-- ราคาส่งเปลี่ยน (ใส่ราคาใหม่ย้อนวัน) → ลงใบใหม่ให้ทุกรายการตั้งแต่วันนั้น
create or replace function public.ft_ic_trg_prices() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare r record; d date;
begin
  d := least(coalesce(new.effective_date, old.effective_date), coalesce(old.effective_date, new.effective_date));
  for r in select distinct i.sale_id from ft_sale_items i join ft_sales s on s.id = i.sale_id
           where s.kind = 'internal' and s.sale_date >= greatest(d,'2026-12-01')
             and i.product_id in (coalesce(new.product_id, old.product_id), coalesce(old.product_id, new.product_id))
  loop perform ft_post_ic(r.sale_id); end loop;
  return null;
end $$;
drop trigger if exists ft_ic_prices on ft_prices;
create trigger ft_ic_prices after insert or update or delete on ft_prices
  for each row execute function ft_ic_trg_prices();

-- ลงย้อน 1 ธ.ค. เป็นต้นไป
select ft_post_ic(s.id) from ft_sales s where s.kind = 'internal' and s.sale_date >= '2026-12-01';
