-- 7 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 00:35): ซัน/เกด ปิดยอดเองตอนกรอกเงินนับ ปุ่ม "เปิดแก้ไขวันนี้" เปลี่ยนชื่อเป็น "ปลดล็อก"
-- แก้แค่ข้อความ error ของ ft_gb_lock_check (ตรรกะเหมือน 26_day_lock.sql)
create or replace function public.ft_gb_lock_check(p_cust uuid, p_date date) returns void
language plpgsql stable set search_path = public as $$
declare v_ent text; v_name text;
begin
  select internal_entity, name into v_ent, v_name from ft_customers where id=p_cust;
  if v_ent in ('GBS','GBK') and exists(select 1 from cash_counts where entity=v_ent and count_date=p_date and is_closed) then
    raise exception '% ปิดยอดวันที่ % แล้ว — ไปหน้าลูกชิ้นปิ้ง เมนูขาย กด "ปลดล็อก" ก่อน แล้วค่อยแก้บิลนี้', v_name, th_date_short(p_date);
  end if;
  perform shop_lock_check(v_ent, p_date);
end $$;
