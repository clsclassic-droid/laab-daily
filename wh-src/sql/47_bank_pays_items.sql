-- 19 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 02:52) — การ์ดยอดโอน: โอนจ่ายจริงต่อร้านค้า + รายการธนาคารอื่นๆ
-- bank_pays  = {"<ร้านค้า>": ยอดโอนจริง}  (ไม่มี key = โอนเท่ายอดบิล) · ส่วนต่างลงบัญชี: บิล > โอนจริง → Dr 1020 / Cr 4900 · บิล < โอนจริง → Dr 6900 / Cr 1020
-- bank_items = [{"t": "interest"|"fee"|"other", "amt": n, "note": ""}]
--   interest = ดอกเบี้ยรับ Dr 1020 / Cr 4900 · fee = ค่าธรรมเนียมธนาคาร Dr 6900 / Cr 1020 · other = คิดในการ์ดอย่างเดียว (บวก = เงินเข้า · ลบ = เงินออก)
-- bank_other / bank_other_note (DB 45) เลิกใช้ในหน้าเว็บ (ยังไม่มีใครกรอก)

alter table public.cash_counts
  add column if not exists bank_pays jsonb not null default '{}'::jsonb,
  add column if not exists bank_items jsonb not null default '[]'::jsonb;

update public.accounts set name = replace(name, 'รายได้อื่น - ', 'รายได้อื่น/ส่วนลดรับ - ')
where code like '4900-%' and name like 'รายได้อื่น - %';

insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, notes, cost_group) values
  ('4900-GBS', 'GBS', 'รายได้อื่น/ส่วนลดรับ - ลูกชิ้นปิ้งซัน', 'revenue', 'credit', true, 'ส่วนลดตอนโอนจ่าย · ดอกเบี้ยรับ (19 ธ.ค. 2569)', null),
  ('4900-GBK', 'GBK', 'รายได้อื่น/ส่วนลดรับ - ลูกชิ้นปิ้งเกด', 'revenue', 'credit', true, 'ส่วนลดตอนโอนจ่าย · ดอกเบี้ยรับ (19 ธ.ค. 2569)', null)
on conflict (code) do nothing;
