-- 6 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 23:07): ร้านลาบแยกบัญชี VAT ซื้อ (1150-LS) — เลิกรวม VAT ซื้อในต้นทุน (ยกเลิก 04_ls_vat_in_cost)
--   ของที่ซื้อ/เบิกจากคลังกลางให้ร้านลาบ → ต้นทุนไม่รวม VAT + Dr 1150-LS เหมือนร้านอื่น
--   จ่าย VAT (ภ.พ.30) ร้านลาบ → หัก 1150-LS ได้ (wh_vat_pay ใช้ vat_in_acc('LS') = 1150-LS อยู่แล้ว)
--   ใบกำกับในนามร้านลาบได้แล้ว (vat_entity = 'LS')
--   รายการซื้อเก่าที่กรอกในหน้าร้านลาบเอง (daily_purchases ก่อน 1 ธ.ค.) ไม่แตะ — ยังรวม VAT ในต้นทุนเหมือนเดิม
insert into accounts (code, entity, name, account_type, normal_balance, is_active, cost_group, notes) values
  ('1150-LS', 'LS', 'ภาษีซื้อ (VAT ซื้อ) - ร้านลาบ', 'asset', 'debit', true, null, 'แยก VAT ซื้อจากต้นทุน (6 ธ.ค. 2569)')
on conflict (code) do nothing;

update inv_entity_accounts set vat_input_account = '1150-LS' where entity = 'LS';

alter table inv_purchases drop constraint if exists inv_purchases_vat_entity_check;
alter table inv_purchases add constraint inv_purchases_vat_entity_check check (vat_entity in ('LS','NS','FT','GBS','GBK'));
alter table inv_bills drop constraint if exists inv_bills_vat_entity_check;
alter table inv_bills add constraint inv_bills_vat_entity_check check (vat_entity in ('LS','NS','FT','GBS','GBK'));

-- ลงบัญชีใหม่รายการคลังกลางของร้านลาบที่มี VAT (ตอนทำมี 1 รายการ: เบิก 5 ธ.ค. VAT 29.79)
do $$ declare r record; begin
  for r in select p.id from inv_purchases p left join inv_locations l on l.code = p.for_loc
            where (l.entity = 'LS' or p.vat_entity = 'LS') and p.vat_amount <> 0 loop
    perform wh_post_purchase(r.id); end loop;
  for r in select m.id from inv_moves m join inv_locations l on l.code = case when m.from_loc = 'main' then m.to_loc else m.from_loc end
            where l.entity = 'LS' and (m.from_loc = 'main' or m.to_loc = 'main') and coalesce(m.unit_vat, 0) <> 0 loop
    perform wh_post_move(r.id); end loop;
end $$;
