-- 30 พ.ย. 2569 บอสหนึ่ง "แก้เลย" 19:23: ราคาตั้งต้นของสินค้า (start_price)
--   หน้าซื้อของใส่ "ราคาครั้งก่อน" ให้อยู่แล้ว (inv_last_prices = ราคาซื้อล่าสุด แปลงตามหน่วยที่กรอก)
--   start_price = ราคาต่อหน่วยเล็ก ใช้แทนเฉพาะสินค้าที่ยังไม่เคยซื้อในเว็บ · ซื้อครั้งแรกแล้วระบบใช้ราคาซื้อล่าสุดเอง
alter table public.inv_items add column if not exists start_price numeric check (start_price is null or start_price >= 0);
comment on column public.inv_items.start_price is 'ราคาตั้งต้นต่อหน่วยเล็ก — ใช้เมื่อยังไม่เคยซื้อ (หลังจากนั้นใช้ราคาซื้อล่าสุด)';
