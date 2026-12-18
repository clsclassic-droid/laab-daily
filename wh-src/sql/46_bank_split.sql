-- 19 ธ.ค. 2569 (บอสหนึ่ง ก2 ข1 "แก้เลย" 01:56) — ร้านลาบ/ก๋วยเตี๋ยว เงิน Grab · ไทยช่วยไทย · ลูกค้าโอน เข้าคนละบัญชีธนาคาร
-- 1020 = บัญชีลูกค้าโอน (เดิม) · 1021 = บัญชี Grab · 1022 = บัญชีไทยช่วยไทย
-- ถอนเข้าลิ้นชัก / ถอนออก เลือกบัญชีได้ (main/grab/thai) · ก2: จ่ายโอนหน้าคลังกลางยังถือว่าจ่ายจาก 1020
-- ข1: ย้ายใบ Grab/ไทยช่วยไทยโอนเข้า ตั้งแต่ 1 ธ.ค. 2569 ไป 1021/1022 — ตอนรันไม่มีรายการ (0 แถว)

insert into public.accounts(code, entity, name, account_type, normal_balance, is_active, notes, cost_group) values
  ('1021-LS', 'LS', 'เงินฝากธนาคาร (บัญชีรับเงิน Grab) - ร้านลาบ', 'asset', 'debit', true, 'Grab โอนเงินเข้าบัญชีนี้ (แยกจากบัญชีลูกค้าโอน 1020) ตั้งแต่ 1 ธ.ค. 2569', null),
  ('1022-LS', 'LS', 'เงินฝากธนาคาร (บัญชีรับเงินไทยช่วยไทย) - ร้านลาบ', 'asset', 'debit', true, 'ไทยช่วยไทยโอนเงินเข้าบัญชีนี้ ตั้งแต่ 1 ธ.ค. 2569', null),
  ('1021-NS', 'NS', 'เงินฝากธนาคาร (บัญชีรับเงิน Grab) - ร้านก๋วยเตี๋ยว', 'asset', 'debit', true, 'Grab โอนเงินเข้าบัญชีนี้ (แยกจากบัญชีลูกค้าโอน 1020) ตั้งแต่ 1 ธ.ค. 2569', null),
  ('1022-NS', 'NS', 'เงินฝากธนาคาร (บัญชีรับเงินไทยช่วยไทย) - ร้านก๋วยเตี๋ยว', 'asset', 'debit', true, 'ไทยช่วยไทยโอนเงินเข้าบัญชีนี้ ตั้งแต่ 1 ธ.ค. 2569', null)
on conflict (code) do nothing;
update public.accounts set name = replace(name, 'เงินฝากธนาคาร - ', 'เงินฝากธนาคาร (บัญชีลูกค้าโอน) - ') where code in ('1020-LS', '1020-NS') and name like 'เงินฝากธนาคาร - %';

alter table public.cash_counts
  add column if not exists bank_withdraw_from text not null default 'main' check (bank_withdraw_from in ('main', 'grab', 'thai')),
  add column if not exists bank_out_from text not null default 'main' check (bank_out_from in ('main', 'grab', 'thai'));

-- ข1 (ไม่มีแถวตอนรัน)
update public.journal_lines jl set account_code = case when je.description like 'Grab%' then '1021-' else '1022-' end || je.entity
from public.journal_entries je
where jl.entry_id = je.id and je.entity in ('LS', 'NS') and je.entry_date >= '2026-12-01'
  and je.description in ('Grab โอนเงินเข้าธนาคาร', 'ไทยช่วยไทยโอนเงินเข้าธนาคาร') and jl.account_code = '1020-' || je.entity;
