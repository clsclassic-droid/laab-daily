# ทดสอบ (14 ธ.ค. 2569): คอลัมน์ "ฝากวันนี้" ตารางค่าแรงหน้าคลังกลาง + ปุ่ม ✕ ช่องค้นหาหน้าสต๊อก
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-13"
def att(i, e, d, amt, dep, ded=0): return {"id": i, "entity": "NS", "work_date": "2026-12-%02d" % d, "employee_id": e, "amount": amt, "deferred": dep, "advance_deducted": ded}
seed = {"employees": [{"id": "e1", "entity": "NS", "name": "น้าศรี", "pay_type": "daily", "rate": 460, "is_active": True},
                      {"id": "e2", "entity": "NS", "name": "พี่เอ๋", "pay_type": "daily", "rate": 570, "is_active": True},
                      {"id": "e3", "entity": "NS", "name": "นุ้ย", "pay_type": "daily", "rate": 360, "is_active": True}],
  # วัน 1: ศรีฝาก 460 + เอ๋ฝาก 570 + นุ้ยจ่ายแล้ว → ฝาก 1,030
  # วัน 2: ศรีฝาก 460 · เอ๋มา·จ่ายแล้ว + รับเงิน 1,000 (ฝากไว้ 570 → รับคืน 570 + เบิก 430) → 460 − 570 = −110
  # วัน 3: ไม่มีฝาก ไม่มีรับ → ว่าง
  "staff_attendance": [att("a1", "e1", 1, 460, True), att("a2", "e2", 1, 570, True), att("a3", "e3", 1, 360, False),
                       att("a4", "e1", 2, 460, True), att("a5", "e2", 2, 570, False), att("a6", "e3", 3, 360, False)],
  "staff_wage_payments": [{"id": "p1", "entity": "NS", "pay_date": "2026-12-02", "employee_id": "e2", "amount": 1000, "note": "x"}],
  "staff_advances": [], "cash_counts": [], "payroll_months": [],
  "inv_items": [{"id": "i1", "name": "โคขุนย่าง", "category": "ค", "unit": "ไม้", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 1},
                {"id": "i2", "name": "ตับหมู", "category": "ค", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 2}],
  "inv_categories": [{"id": "c1", "name": "ค", "group_id": "g1", "sort_order": 1, "is_active": True}],
  "inv_cat_groups": [{"id": "g1", "name": "ก", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
  "inv_purchases": [{"id": "pp1", "purchase_date": "2026-12-01", "item_id": "i1", "qty": 5, "unit_price": 10, "amount": 50, "for_loc": "main", "paid_from": "pool", "paid_entity": None, "has_tax_invoice": False},
                    {"id": "pp2", "purchase_date": "2026-12-01", "item_id": "i2", "qty": 5, "unit_price": 10, "amount": 50, "for_loc": "main", "paid_from": "pool", "paid_entity": None, "has_tax_invoice": False}],
  "inv_moves": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=wage&wg=NS&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".wg-wrap table", timeout=15000); pg.wait_for_timeout(300)
    heads = pg.locator(".wg-wrap thead th").all_inner_texts()
    check("หัวคอลัมน์สุดท้าย = ฝากวันนี้ ต่อจาก ออกจากลิ้นชัก", heads[-1].replace("\n", "") == "ฝากวันนี้" and heads[-2] == "ออกจากลิ้นชัก", heads)
    def last(i): return pg.locator(".wg-wrap tbody tr").nth(i - 1).locator("td").last
    check("วัน 1 ฝาก 1,030", last(1).inner_text() == "1,030", last(1).inner_text())
    check("วัน 2 ฝาก −110 (ติดลบ สีแดง · ส่วนเบิกไม่นับ)", last(2).inner_text() == "-110" and "neg" in (last(2).get_attribute("class") or ""), (last(2).inner_text(), last(2).get_attribute("class")))
    check("วัน 3 ว่าง", last(3).inner_text() == "", last(3).inner_text())
    nf = [len(r) for r in pg.evaluate("[...document.querySelectorAll('.wg-wrap tfoot tr')].map(r => [...r.children])")]
    nh = len(heads)
    check("แถวสรุปท้ายตารางจำนวนช่องเท่าหัวตาราง", all(n == nh for n in nf), (nf, nh))
    real = [e for e in errs if "Warning:" not in e]; check("ค่าแรงไม่มี error", not real, real[:5]); b.close()
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("input[placeholder='หาของ...']", timeout=15000); pg.wait_for_timeout(300)
    inp = pg.locator("input[placeholder='หาของ...']")
    check("ช่องว่าง ไม่มีปุ่ม ✕", pg.locator("button.sbox-x").count() == 0)
    inp.fill("โคข"); pg.wait_for_timeout(200)
    x = pg.locator("button.sbox-x"); check("มีปุ่ม ✕", x.count() == 1)
    x.click(); pg.wait_for_timeout(200)
    check("กด ✕ → ช่องว่าง ปุ่มหาย", inp.input_value() == "" and pg.locator("button.sbox-x").count() == 0, inp.input_value())
    real = [e for e in errs if "Warning:" not in e]; check("สต๊อกไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
