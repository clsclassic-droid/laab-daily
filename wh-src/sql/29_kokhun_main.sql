-- 8 ธ.ค. 2569 (บอสหนึ่ง 15:35): โคขุน = โคขุนย่าง (รวมเป็นตัวเดียว · ราคาไม้ละ 10 ย้อนหลังตั้งแต่ 1 ธ.ค.)
--   เก็บที่คลังกลางอย่างเดียว (ไม่เก็บที่โรงงาน) · อยู่หมวด "ค่าแคปหมู ถั่ว ขนม ของหวาน โคขุนย่าง"
-- (ทำผ่าน SQL ตรงแล้ว: ย้ายบิลซื้อ 13 พ.ย. ไปตัวเดิม ลบตัวซ้ำ เปลี่ยนชื่อ ic_unit_cost 8→10 · แก้ใบ GBK-2612xx-F / FS-GBK-2612xx วันที่ 1-6 ธ.ค. โคขุน ×10 รวม +882)
update public.inv_categories set name = 'ค่าแคปหมู ถั่ว ขนม ของหวาน โคขุนย่าง' where name = 'ค่าแคปหมู ถั่ว ขนม ของหวาน';
update public.inv_items set category = 'ค่าแคปหมู ถั่ว ขนม ของหวาน โคขุนย่าง' where category = 'ค่าแคปหมู ถั่ว ขนม ของหวาน';
update public.inv_items set category = 'ค่าแคปหมู ถั่ว ขนม ของหวาน โคขุนย่าง', updated_at = now() where name = 'โคขุนย่าง' and unit = 'ไม้';

-- ตั้งแต่ 8 ธ.ค. 2569 ของซื้อมา (ไม่ได้ผลิตเอง เช่น โคขุนย่าง) เบิกจากคลังกลาง = ลงต้นทุนร้านตอนเบิกแล้ว (wh_move_cost)
--   → ไม่คิดต้นทุนไม้ที่ขายได้ซ้ำ / ไม่ตั้งหนี้โรงลูกชิ้น · ก่อนวันนั้นคิดเหมือนเดิม (ของโรงงาน ค้างจ่ายโรงลูกชิ้น)
create or replace function public.gb_post_stick_cost(p_ent text, p_date date, p_sold jsonb)
 returns numeric language plpgsql security definer set search_path to 'public'
as $function$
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
           where i.unit = 'ไม้' and (e.value #>> '{}')::numeric > 0
             and (i.is_produced or p_date < '2026-12-08')
           order by i.sort_order, i.name loop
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
end $function$;
