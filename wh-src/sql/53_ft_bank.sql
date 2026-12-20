-- 20 ธ.ค. 2569 (บอสหนึ่ง "ทำ 1 2 3 เลย" 16:59): บัญชีธนาคารที่เคยเรียก "บัญชีซัน" จริงๆ เป็นบัญชีของโรงลูกชิ้น ("บัญชีโรงงาน")
--   ลูกค้าโรงงานและลูกค้าซันโอนเข้าบัญชีนี้ · เริ่มนับ 20 ธ.ค. 2569 (ไม่แก้ย้อนหลัง) · 1020-GBS ไม่เคยมีรายการ
insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, notes)
values ('1020-FT','FT','เงินฝากธนาคาร (บัญชีโรงงาน) - โรงลูกชิ้น','asset','debit',true,
        'บัญชีโรงงาน: ลูกค้าโรงงาน + ลูกค้าซันโอนเข้า (ซัน = FT ค้างซัน 1143-GBS/2105-FT) · เริ่ม 20 ธ.ค. 2569')
on conflict (code) do nothing;
update public.accounts set is_active = false, notes = coalesce(notes,'') || ' · เลิกใช้ 20 ธ.ค. 2569 → 1020-FT (บัญชีโรงงาน)' where code = '1020-GBS';
update public.inv_entity_accounts set bank_account = '1020-FT' where entity = 'FT';
-- บัญชีเดียวกันจริง → เปลี่ยนรหัสแถว (ไม่ใช้ delete)
update public.bank_accounts set code = '1020-FT', updated_at = now() where code = '1020-GBS'
  and not exists (select 1 from public.bank_accounts where code = '1020-FT');
insert into public.bank_accounts(code) values ('1020-FT') on conflict (code) do nothing;
