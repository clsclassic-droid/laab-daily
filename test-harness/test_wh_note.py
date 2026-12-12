# ทดสอบ: ช่อง "หมายเหตุ" ใต้ซื้อร้าน หน้าซื้อของ (wh)
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def item(i, n, s): return {"id": i, "name": n, "category": "ค่าอาหาร", "unit": "บิล", "is_active": True, "def_for_loc": "home", "def_paid_from": "pool", "sort_order": s}
seed = {"inv_items": [item("i1", "พ่อ แม่ (อาหาร)", 1), item("i2", "เอก อิม (อาหาร)", 2)],
  "inv_categories": [{"id": "c1", "name": "ค่าอาหาร", "group_id": "g1", "sort_order": 1, "is_active": True}],
  "inv_cat_groups": [{"id": "g1", "name": "ค่าใช้จ่ายบ้าน", "sort_order": 1, "is_active": True, "home_only": True}], "stores": [],
  "inv_purchases": [{"id": "p9", "purchase_date": D, "item_id": "i2", "qty": 1, "unit_price": 100, "amount": 100, "for_loc": "home", "paid_from": "pool", "paid_entity": None, "has_tax_invoice": False, "vendor_name": None, "note": "ชื่อเดิมซ่อมรถ", "bill_id": None}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else "")); 
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&date=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("text=ค่าอาหาร"); pg.click("text=ค่าอาหาร"); pg.wait_for_timeout(300)
    rows = pg.locator(".qi"); check("พบ 2 แถวสินค้า", rows.count() == 2, rows.count())
    # แถว 1 (ยังไม่ซื้อ): แตะชื่อ → กาง → ช่องหมายเหตุอยู่ใต้ช่องร้าน
    rows.nth(0).locator(".qn").click()
    note = rows.nth(0).locator("input.qnoteinp"); check("มีช่องหมายเหตุ", note.count() == 1)
    box_v = rows.nth(0).locator("input.qvend").bounding_box(); box_n = note.bounding_box()
    check("หมายเหตุอยู่ใต้ช่องร้าน", box_n["y"] > box_v["y"] + 10, (box_v, box_n))
    note.fill("ค่าข้าวเที่ยง"); note.blur(); pg.wait_for_timeout(300)
    check("พิมพ์หมายเหตุอย่างเดียวยังไม่บันทึก", not [l for l in pg.evaluate("window.__log") if l["table"] == "inv_purchases"], pg.evaluate("window.__log"))
    check("ข้อความยังอยู่ในช่อง", note.input_value() == "ค่าข้าวเที่ยง", note.input_value())
    qx = rows.nth(0).locator(".qm input.qx"); qx.nth(0).fill("1"); qx.nth(1).fill("250"); qx.nth(1).blur(); pg.wait_for_timeout(500)
    ins = [l for l in pg.evaluate("window.__log") if l["op"] == "insert" and l["table"] == "inv_purchases"]
    check("ใส่จำนวน+ราคา → insert 1 ครั้ง", len(ins) == 1, ins)
    if ins: check("insert มี note", ins[0]["rows"][0].get("note") == "ค่าข้าวเที่ยง", ins[0]["rows"][0]); check("ยอด 250", ins[0]["rows"][0]["amount"] == 250)
    # แถว 2 (มีหมายเหตุเดิม): แก้ราคา → note เดิมต้องไม่หาย
    rows = pg.locator(".qi"); r2 = rows.nth(1)
    if r2.locator("input.qnoteinp").count() == 0: r2.locator(".qn").click()
    check("แสดงหมายเหตุเดิม", r2.locator("input.qnoteinp").input_value() == "ชื่อเดิมซ่อมรถ", r2.locator("input.qnoteinp").input_value())
    q2 = r2.locator(".qm input.qx"); q2.nth(1).fill("120"); q2.nth(1).blur(); pg.wait_for_timeout(500)
    up = [l for l in pg.evaluate("window.__log") if l["op"] == "update" and l["table"] == "inv_purchases"]
    check("แก้ราคา → update", len(up) == 1, up)
    if up: check("note เดิมไม่หาย", up[0]["patch"].get("note") == "ชื่อเดิมซ่อมรถ", up[0]["patch"])
    # ล้างหมายเหตุ → null
    n2 = pg.locator(".qi").nth(1).locator("input.qnoteinp"); n2.fill(""); n2.blur(); pg.wait_for_timeout(500)
    up = [l for l in pg.evaluate("window.__log") if l["op"] == "update" and l["table"] == "inv_purchases"]
    check("ล้างหมายเหตุ → note เป็น null", up and up[-1]["patch"].get("note") is None, up[-1:] )
    check("ไม่มี error ในหน้า", not errs, errs[:3]); pg.screenshot(path="/tmp/th/wh_note.png", full_page=True); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
