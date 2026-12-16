# ทดสอบ (16 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): หน้ารายจ่าย กด "แก้รายการของในหมวดนี้" แล้วช่อง หน่วยเล็ก/ซื้อเป็น/ละ ต้องโชว์ค่าจริงของสินค้า
# (บั๊กเดิม: ค่าราคา/ยอดรวมจากช่องกรอกซื้อค้างอยู่ในช่อง → แตะออกแล้วบันทึกทับ buy_unit/pack_qty)
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-16"
seed = {"inv_items": [{"id": "i1", "name": "กระดาษม้วน", "category": "ของใช้", "unit": "ม้วน", "buy_unit": "แพ็ค", "pack_qty": 8, "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 1}],
  "inv_categories": [{"id": "c1", "name": "ของใช้", "group_id": "g1", "sort_order": 1, "is_active": True}],
  "inv_cat_groups": [{"id": "g1", "name": "ของใช้", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
  "inv_purchases": [{"id": "p1", "purchase_date": D, "item_id": "i1", "qty": 8, "unit_price": 16.875, "amount": 135, "for_loc": "main", "paid_from": "pool", "created_at": "2026-12-16T05:00:00Z"}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".qct"); pg.wait_for_timeout(300)
    if not pg.locator(".qi", has_text="กระดาษม้วน").count(): pg.click(".qct:has-text('ของใช้')"); pg.wait_for_timeout(300)
    row = pg.locator(".qi", has_text="กระดาษม้วน").first
    check("ก่อนแก้: ช่องกรอกซื้อมีค่า (1 แพ็ค · 135)", row.locator("input.qx").count() == 3)
    pg.get_by_text("แก้รายการของในหมวดนี้").first.click(); pg.wait_for_timeout(300)
    row = pg.locator(".qi").first   # โหมดแก้: ชื่อเป็นช่องกรอก
    v = [row.locator(f"input[aria-label='{l}']").input_value() for l in ["หน่วยเล็ก", "หน่วยซื้อ", "จำนวนต่อหน่วยซื้อ"]]
    check("โหมดแก้ค่าปกติ: ม้วน · แพ็ค · 8 (ไม่ใช่ค่าราคา/ยอดรวมค้าง)", v == ["ม้วน", "แพ็ค", "8"], v)
    for l in ["หน่วยเล็ก", "หน่วยซื้อ", "จำนวนต่อหน่วยซื้อ"]:
        row.locator(f"input[aria-label='{l}']").click(); pg.keyboard.press("Tab"); pg.wait_for_timeout(150)
    pg.wait_for_timeout(400)
    it = pg.evaluate("window.__db")["inv_items"][0]
    check("แตะเข้า-ออกทุกช่อง ไม่บันทึกทับ", (it["unit"], it["buy_unit"], it["pack_qty"]) == ("ม้วน", "แพ็ค", 8), it)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
