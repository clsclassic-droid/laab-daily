-- 74 · แก้/กรอก "ได้กี่ไม้" ของบิลวันเดียวกับวันนับ → สต๊อกเปลี่ยนตาม (1 ม.ค. 2570 บอสหนึ่ง "แก้เลย" 19:09)
--   เหตุ: เดิมถือว่า "นับวันเดียวกันหลังลงบิล = นับรวมแล้ว" → แก้ 380 → 590 แล้วสต๊อกไม่ขยับ · ปรับยอด error เฉพาะวันนับที่อยู่หลังวันของบิล
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.stick_count_absorb(uuid,uuid,date,numeric)'::regprocedure);
  n := replace(d, $x$and (k.count_date > p_date or (k.count_date = p_date and k.created_at > (select s.created_at from ft_sales s where s.id = p_sale)))$x$, $x$and k.count_date > p_date$x$);
  if n = d then raise exception 'ไม่พบจุดแก้ใน stick_count_absorb'; end if;
  execute n;
end $do$;
