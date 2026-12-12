# ชุดทดสอบจำลอง (test-harness)
ทดสอบหน้าเว็บในเบราว์เซอร์จริง (Playwright/Chromium) โดยใช้ supabase ปลอมในหน่วยความจำ — **ไม่แตะฐานข้อมูลจริง**

- รัน: `bash test-harness/run_all.sh` (ต้อง `npm install` ที่รากรีโปก่อน · มี Playwright python)
- `fake-supabase.js` สลับแทน `@supabase/supabase-js` ตอน build ทดสอบ (esbuild --alias) · ข้อมูลตั้งต้นส่งผ่าน `window.__seed` · ดูผลที่ `window.__log` / `window.__db`
- ชุดทดสอบปัจจุบัน: `test_wh_note.py` (ช่องหมายเหตุหน้าซื้อของ) · `test_ft_wage.py` (การ์ดค่าแรงโรงลูกชิ้น เบิกเพิ่ม/ค้างเบิก)
- เพิ่มทดสอบใหม่: ก๊อป `test_wh_note.py` เป็นแบบ ตั้ง seed ตามตารางที่หน้านั้นอ่าน
- **ทดสอบไม่ได้:** หน้าตา/การแตะบน iPad จริง · trigger และ RLS ในฐานข้อมูลจริง · `or()` ของ supabase (ปลอมไม่กรอง)
