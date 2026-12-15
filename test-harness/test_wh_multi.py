# ทดสอบ (15 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย"): หน้ารายจ่าย สินค้าที่วันนี้ซื้อหลายรายการ โชว์ทุกรายการในแถว แก้จำนวน×ราคาตรงบรรทัดได้
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-15"
seed = {"inv_items": [{"id": "i1", "name": "พริกแดง", "category": "ค่าผัก", "unit": "กก.", "buy_unit": "ถุง", "pack_qty": 10, "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 1},
                      {"id": "i2", "name": "ผักชี", "category": "ค่าผัก", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ls", "def_paid_from": "pool", "sort_order": 2}],
  "inv_categories": [{"id": "c1", "name": "ค่าผัก", "group_id": "g1", "sort_order": 1, "is_active": True}],
  "inv_cat_groups": [{"id": "g1", "name": "วัตถุดิบ", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
  "inv_purchases": [
    {"id": "p1", "purchase_date": D, "item_id": "i1", "qty": 5, "unit_price": 28, "amount": 140, "for_loc": "ls", "paid_from": "pool", "vendor_name": "ตลาดเมืองทอง", "created_at": "2026-12-15T04:00:00Z"},
    {"id": "p2", "purchase_date": D, "item_id": "i1", "qty": 46, "unit_price": 28, "amount": 1288, "for_loc": "main", "paid_from": "pool", "vendor_name": "ตลาดเมืองทอง", "created_at": "2026-12-15T10:00:00Z"}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def P(pg, i): return next((x for x in pg.evaluate("window.__db")["inv_purchases"] if x["id"] == i), None)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".qct"); pg.wait_for_timeout(300)
    if not pg.locator(".qi", has_text="พริกแดง").count(): pg.click(".qct:has-text('ค่าผัก')"); pg.wait_for_timeout(300)
    row = pg.locator(".qi", has_text="พริกแดง").first
    t = row.inner_text()
    check("แถวพริกแดง โชว์ 2 รายการ (ร้านลาบ 5 · คลังกลาง 46 ถุงไม่ลงตัว→กก.)", row.locator(".qline:not(.qlsum)").count() == 2 and "ร้านลาบ" in t and "คลังกลาง" in t, t)
    check("ไม่มีข้อความ แก้ในตารางด้านล่าง", "แก้ในตารางด้านล่าง" not in t)
    check("รวม 2 รายการ 1,428.00", "1,428.00" in row.locator(".qlsum").inner_text(), row.locator(".qlsum").inner_text())
    q2 = row.locator("input[aria-label='จำนวน พริกแดง คลังกลาง']")
    check("ค่าในช่อง: 46 กก. × 28", q2.input_value() == "46" and row.locator("input[aria-label='ราคา พริกแดง คลังกลาง']").input_value() == "28")
    q2.fill("40"); q2.blur(); pg.wait_for_timeout(600)
    x = P(pg, "p2")
    check("แก้คลังกลาง 40 → qty 40 · amount 1,120 · ร้านลาบไม่เปลี่ยน", (x["qty"], x["amount"]) == (40, 1120) and P(pg, "p1")["qty"] == 5, (x, P(pg, "p1")))
    row = pg.locator(".qi", has_text="พริกแดง").first
    pr = row.locator("input[aria-label='ราคา พริกแดง ร้านลาบ']"); pr.fill("30"); pr.blur(); pg.wait_for_timeout(600)
    check("แก้ราคาร้านลาบ 30 → 150", (P(pg, "p1")["unit_price"], P(pg, "p1")["amount"]) == (30, 150), P(pg, "p1"))
    row = pg.locator(".qi", has_text="พริกแดง").first
    row.locator(".qn").click(); pg.wait_for_timeout(200)
    check("แตะชื่อตอนมีหลายรายการ → ไม่กางช่องค่าตั้งต้น (คชจ.ของ/ใช้เงิน)", pg.locator(".qi", has_text="พริกแดง").first.locator(".qopt").count() == 0)
    row.locator(".qline", has_text="คลังกลาง").locator("button", has_text="แก้อื่นๆ").click(); pg.wait_for_timeout(400)
    check("แก้อื่นๆ → เปิดฟอร์มแก้รายการซื้อ", "แก้รายการซื้อ" in pg.inner_text("body"))
    row = pg.locator(".qi", has_text="พริกแดง").first
    q1 = row.locator("input[aria-label='จำนวน พริกแดง ร้านลาบ']"); q1.fill(""); q1.blur(); pg.wait_for_timeout(600)
    check("ลบจำนวนร้านลาบ (ยืนยัน) → ลบรายการนั้น · เหลือคลังกลาง", P(pg, "p1") is None and P(pg, "p2") is not None)
    row = pg.locator(".qi", has_text="พริกแดง").first
    check("เหลือรายการเดียว → กลับเป็นแถวกรอกปกติ (ถุงไม่ลงตัว แสดง 40)", row.locator(".qml").count() == 0 and row.locator(".qm input.qx").first.input_value() in ("40", "4"), row.inner_text())
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5])
    pg.set_viewport_size({"width": 390, "height": 900}); b.close()
    # ภาพมือถือ 2 รายการ
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_selector(".qct"); pg.wait_for_timeout(300)
    if not pg.locator(".qi", has_text="พริกแดง").count(): pg.click(".qct:has-text('ค่าผัก')"); pg.wait_for_timeout(300)
    pg.locator(".qi", has_text="พริกแดง").first.screenshot(path="/tmp/th/wh_multi_phone.png")
    pg.set_viewport_size({"width": 1024, "height": 900}); pg.wait_for_timeout(200)
    pg.locator(".qi", has_text="พริกแดง").first.screenshot(path="/tmp/th/wh_multi_ipad.png"); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
