-- 71 · VAT ขายโรงลูกชิ้น รวมค่าส่งที่เก็บจากลูกค้า (30 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") ฐานภาษี ม.79 · ค่าส่งอยู่ในใบขายรายวัน บัญชี 6510-FT
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.wh_post_vat(text,text)'::regprocedure);
  if position('6510-FT' in d) > 0 then return; end if;
  n := replace(d, $x$  v := round(gross * 7 / 107, 2);$x$, $x$  if p_ent = 'FT' then
    gross := gross + coalesce((select sum(l.credit - l.debit) from journal_entries j join journal_lines l on l.entry_id = j.id
      where j.entity = 'FT' and j.source_type = 'sales' and l.account_code = '6510-FT' and j.entry_date between d_start and d_end), 0);
  end if;
  v := round(gross * 7 / 107, 2);$x$);
  if n = d then raise exception 'ไม่พบจุดแก้ใน wh_post_vat'; end if;
  execute n;
  perform wh_post_vat('FT', '2026-12');
end $do$;
