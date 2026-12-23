-- 65: เลือกหน่วยที่แสดงต่อสินค้า (หน่วยซื้อ/หน่วยเล็ก) — แค่การแสดงผล ข้อมูลเก็บเป็นหน่วยเล็กเสมอ
alter table public.inv_items add column show_pack boolean not null default false;
comment on column public.inv_items.show_pack is 'หน้าคลังกลาง: แสดงจำนวนเป็นหน่วยซื้อ (buy_unit) แทนหน่วยเล็ก (unit) — แค่การแสดงผล ข้อมูลเก็บเป็นหน่วยเล็กเสมอ';
update public.inv_items set show_pack = true where name = 'น้ำแข็ง' and buy_unit = 'ถุง';
