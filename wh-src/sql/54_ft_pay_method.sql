-- 20 ธ.ค. 2569 (บอสหนึ่ง "ทำ 1 2 3 เลย"): โรงลูกชิ้นรับเงิน เลือก เงินสด/โอน · โอน = เข้าบัญชีโรงงาน 1020-FT (DB 53)
--   เริ่มนับ 20 ธ.ค. 2569 ไม่แก้ย้อนหลัง (รับเงินก่อนวันนั้น = เงินสดเสมอ)
--   แก้ฟังก์ชันเดิมด้วยการแทนข้อความ (ตรวจว่าเจอข้อความเดิมทุกจุด ไม่เจอ = หยุด ไม่แก้อะไร)
do $mig$
declare d text; n text;
begin
  -- 1) ft_save_record: บิลขายพร้อมรับเงิน → r->>'payMethod'
  d := pg_get_functiondef('public.ft_save_record(jsonb)'::regprocedure);
  n := replace(d, $o$values(v_rdate,v_cid,v_paid,'cash',v_sale,'with_sale');$o$,
    $o$values(v_rdate,v_cid,v_paid,case when r->>'payMethod'='transfer' and v_rdate>=date '2026-12-20' then 'transfer' else 'cash' end,v_sale,'with_sale');$o$);
  if n = d then raise exception 'ft_save_record: ไม่เจอจุดที่ต้องแก้'; end if;
  execute n;

  -- 2) ft_save_business action payment (ชำระหนี้ภายหลัง) → payment.method
  d := pg_get_functiondef('public.ft_save_business(jsonb)'::regprocedure);
  n := replace(d, $o$values(v_date,v_cid,(v_rec->>'amount')::numeric,'cash',nullif(v_rec->>'note',''),v_rec->>'id','later');$o$,
    $o$values(v_date,v_cid,(v_rec->>'amount')::numeric,case when v_rec->>'method'='transfer' and v_date>=date '2026-12-20' then 'transfer' else 'cash' end,nullif(v_rec->>'note',''),v_rec->>'id','later');$o$);
  if n = d then raise exception 'ft_save_business: ไม่เจอจุดที่ต้องแก้'; end if;
  execute n;

  -- 3) ft_api_business: รายการชำระหนี้ส่ง method มาด้วย (เฉพาะโอน)
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='ft_api_business';
  n := replace(d, $o$'amount',r.amount,'note',coalesce(r.note,''),'voided',case when r.is_voided then true end)) order by r.receipt_date, r.created_at)$o$,
    $o$'amount',r.amount,'note',coalesce(r.note,''),'method',case when r.payment_method='transfer' then 'transfer' end,'voided',case when r.is_voided then true end)) order by r.receipt_date, r.created_at)$o$);
  if n = d then raise exception 'ft_api_business: ไม่เจอจุดที่ต้องแก้'; end if;
  execute n;

  -- 4) ft_post_sales_day: รับเงินโอน Dr 1020-FT แทน 1010-FT
  d := pg_get_functiondef('public.ft_post_sales_day(date)'::regprocedure);
  n := replace(replace(d, $o$select r.amount from ft_receipts r$o$, $o$select r.amount, r.payment_method from ft_receipts r$o$),
    $o$union all select '1010-FT', amount from r$o$, $o$union all select case when payment_method='transfer' then '1020-FT' else '1010-FT' end, amount from r$o$);
  if n = d or strpos(n, '1020-FT') = 0 or strpos(n, 'r.payment_method from') = 0 then raise exception 'ft_post_sales_day: ไม่เจอจุดที่ต้องแก้'; end if;
  execute n;

  -- 5) ft_rec_rows: บิลที่รับเงินโอน ส่ง 'payMethod':'transfer' (บิลเงินสดเดิมข้อมูลเหมือนเดิม → ลายนิ้วมือ/แคช iPad ไม่เปลี่ยน)
  d := pg_get_functiondef('public.ft_rec_rows(text,text[])'::regprocedure);
  n := replace(replace(d, $o$select r.sale_id, sum(r.amount) amount, min(r.receipt_date) rdate from ft_receipts r$o$,
      $o$select r.sale_id, sum(r.amount) amount, min(r.receipt_date) rdate, bool_or(r.payment_method='transfer') tr from ft_receipts r$o$),
    $o$'receiptDate',pd.rdate,$o$, $o$'receiptDate',pd.rdate,'payMethod',case when pd.tr then 'transfer' end,$o$);
  if n = d or strpos(n, 'payMethod') = 0 or strpos(n, ') tr from') = 0 then raise exception 'ft_rec_rows: ไม่เจอจุดที่ต้องแก้'; end if;
  execute n;
end $mig$;

-- 6) บัญชีโรงงาน 1020-FT ไม่มีการ์ดยอดโอนหน้าร้าน → ยอดที่จดมาจากแท็บบัญชีธนาคาร (bank_snapshots) เหมือนบัญชี Grab
create or replace function public.bank_recorded(p_code text, p_from date, p_to date)
returns table(rec_date date, balance numeric, src text) language sql stable set search_path = public as $$
  select c.count_date, c.bank_close, 'card'::text from cash_counts c
   where p_code like '1020-%' and p_code <> '1020-FT' and c.entity = bank_entity(p_code) and c.bank_close is not null
     and c.count_date between p_from and p_to
  union all
  select s.snap_date, s.balance, 'snap'::text from bank_snapshots s
   where (p_code not like '1020-%' or p_code = '1020-FT') and s.code = p_code and s.snap_date between p_from and p_to
$$;
