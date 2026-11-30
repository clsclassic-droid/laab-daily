-- 30 พ.ย. 2569 รอบ 2: "บ้าน" เป็นปลายทางเบิก/ซื้อของ — ไม่มีกิจการ (entity null) จึงไม่ลงบัญชีร้านไหน
--   เบิกจากคลังกลางไปบ้าน: สต๊อกคลังกลางลด · wh_post_move ไม่พบกิจการ → ไม่ลงบัญชี (เหมือนของเสีย แต่แยกเป็นบ้าน)
--   ซื้อให้บ้าน: wh_post_purchase ไม่ลงต้นทุนร้าน · ถ้าจ่ายจากเงินร้าน → ลง "จ่ายแทน" (ทุนเจ้าของ) ของร้านนั้นตามเดิม
insert into public.inv_locations(code, name, entity, is_active, sort_order) values ('home', 'บ้าน', null, true, 7)
on conflict (code) do nothing;
