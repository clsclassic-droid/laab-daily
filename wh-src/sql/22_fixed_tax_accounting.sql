-- 6 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 00:29): เมนู คชจ.คงที่ เพิ่ม ค่าทำบัญชี · ภาษีสรรพสามิต · ภาษีบุคคลธรรมดา (บ้าน)
-- 6360 ค่าทำบัญชี / 6370 ภาษีสรรพสามิต/ใบอนุญาต — ทุกกิจการ (ค่าใช้จ่ายร้าน, cost_group waste_misc)
insert into accounts (code, entity, name, account_type, normal_balance, is_active, cost_group, notes)
select b.code || '-' || e.ent, e.ent, b.name || ' - ' || e.ename, 'expense', 'debit', true, 'waste_misc', 'คชจ.คงที่ (6 ธ.ค. 2569)'
from (values ('6360', 'ค่าทำบัญชี'), ('6370', 'ภาษีสรรพสามิต/ใบอนุญาต')) b(code, name)
cross join (values ('LS', 'ร้านลาบ'), ('NS', 'ร้านก๋วยเตี๋ยว'), ('FT', 'โรงลูกชิ้น'), ('GBS', 'ลูกชิ้นปิ้งซัน'), ('GBK', 'ลูกชิ้นปิ้งเกด')) e(ent, ename)
on conflict (code) do nothing;

-- คอลัมน์บ้าน: acct = ค่าทำบัญชี (บ้าน) · pit = ภาษีเงินได้บุคคลธรรมดา (ภาษีของเจ้าของ ไม่หักกำไรร้านไหน)
alter table home_fixed drop constraint home_fixed_kind_check;
alter table home_fixed add constraint home_fixed_kind_check check (kind = any (array['rent', 'elec', 'water', 'net', 'acct', 'pit']));
