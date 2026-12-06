-- 6 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 23:07): หัวข้อ "ค่าใช้จ่ายบ้าน" เลือก คชจ.ของ เป็นร้านไม่ได้ — เป็นของบ้านเสมอ
--   เดิม: ถ้าเปลี่ยน คชจ.ของ เป็นร้าน → ลงเป็นค่าใช้จ่ายเบ็ดเตล็ดของร้านนั้น (กดผิดแล้วกำไรร้านเพี้ยน)
--   ตอนนี้: หัวข้อที่ติ๊ก home_only → ฐานข้อมูลบังคับ for_loc / def_for_loc = 'home' ทุกครั้ง (หน้าเว็บล็อกช่องไว้ด้วย)
alter table public.inv_cat_groups add column if not exists home_only boolean not null default false;
comment on column public.inv_cat_groups.home_only is 'หัวข้อของบ้านเท่านั้น — รายการในหัวข้อนี้ คชจ.ของ = บ้าน เสมอ (6 ธ.ค. 2569)';
update public.inv_cat_groups set home_only = true where name = 'ค่าใช้จ่ายบ้าน';

create or replace function public.inv_is_home_only(p_item uuid) returns boolean
language sql stable set search_path = public as $$
  select coalesce((select g.home_only from inv_items i join inv_categories c on c.name = i.category
                     join inv_cat_groups g on g.id = c.group_id where i.id = p_item), false)
$$;

create or replace function public.inv_purchase_home_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if inv_is_home_only(new.item_id) then new.for_loc := 'home'; end if;
  return new;
end $$;
drop trigger if exists inv_purchases_home_only on public.inv_purchases;
create trigger inv_purchases_home_only before insert or update of for_loc, item_id on public.inv_purchases
  for each row execute function inv_purchase_home_only();

create or replace function public.inv_item_home_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from inv_categories c join inv_cat_groups g on g.id = c.group_id
              where c.name = new.category and g.home_only) then new.def_for_loc := 'home'; end if;
  return new;
end $$;
drop trigger if exists inv_items_home_only on public.inv_items;
create trigger inv_items_home_only before insert or update of def_for_loc, category on public.inv_items
  for each row execute function inv_item_home_only();
