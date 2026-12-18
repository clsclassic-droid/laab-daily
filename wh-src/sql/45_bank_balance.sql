-- 18 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 20:59) — ยอดโอนคิดจากยอดธนาคาร: ร้านลาบ · ร้านก๋วยเตี๋ยว · ซัน (+ เกดใช้ได้)
-- ปิดร้านกรอก "ยอดธนาคารตอนปิดร้าน" ครั้งเดียว → หน้าเว็บคิดยอดโอนวันนี้ = ยอดปิด − ยอดตั้งต้น ± รายการธนาคารอื่นของวันนั้น
-- ยอดตั้งต้น = ยอดปิดวันก่อนล่าสุด (bank_close) · วันแรก/อยากตั้งใหม่ = กรอก bank_open ของวันนั้น
-- bank_out = ถอนเงินธนาคารออก (เข้ากองกลาง/ใช้ส่วนตัว) ลงบัญชี Dr 3020 / Cr 1020

alter table public.cash_counts
  add column if not exists bank_open numeric,
  add column if not exists bank_close numeric,
  add column if not exists bank_other numeric not null default 0,
  add column if not exists bank_other_note text,
  add column if not exists bank_out numeric not null default 0;
comment on column public.cash_counts.bank_open is 'ยอดธนาคารตั้งต้น (กรอกเอง วันแรก/ตั้งใหม่) — ว่าง = ใช้ bank_close วันก่อนล่าสุด';
comment on column public.cash_counts.bank_close is 'ยอดธนาคารตอนปิดร้าน (ดูในแอปธนาคาร)';
comment on column public.cash_counts.bank_other is 'เงินเข้า(+)/ออก(−) บัญชีธนาคารอื่นๆ ที่ไม่ใช่ยอดขาย';
comment on column public.cash_counts.bank_out is 'ถอนเงินธนาคารออก เข้ากองกลาง/ใช้ส่วนตัว (Dr 3020 / Cr 1020)';

-- ซันเพิ่งมีบัญชีธนาคาร · เกดมีบัญชีแล้วแต่ยังไม่มีบัญชีถอนใช้ส่วนตัว
insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, notes, cost_group) values
  ('1020-GBS', 'GBS', 'เงินฝากธนาคาร - ลูกชิ้นปิ้งซัน', 'asset', 'debit', true, 'บัญชีธนาคารของซัน รับเงินโอนจากลูกค้า (18 ธ.ค. 2569)', null),
  ('4020-GBS', 'GBS', 'รายได้ขาย-เงินโอน - ลูกชิ้นปิ้งซัน', 'revenue', 'credit', true, 'ลูกค้าโอนเข้าบัญชีซัน', null),
  ('3020-GBS', 'GBS', 'ส่งเงินเข้ากองกลาง/ถอนใช้ส่วนตัว - ลูกชิ้นปิ้งซัน', 'equity', 'debit', true, null, null),
  ('3020-GBK', 'GBK', 'ส่งเงินเข้ากองกลาง/ถอนใช้ส่วนตัว - ลูกชิ้นปิ้งเกด', 'equity', 'debit', true, null, null)
on conflict (code) do nothing;
