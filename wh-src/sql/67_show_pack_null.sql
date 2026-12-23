-- 67: show_pack ว่าง = ยังไม่เคยเลือก (หน้ารายจ่าย = หน่วยซื้อ · หน้าสต๊อก = หน่วยเล็ก)
alter table public.inv_items alter column show_pack drop not null, alter column show_pack drop default;
update public.inv_items set show_pack = case when name = 'น้ำแข็ง' then true end where show_pack = false;
