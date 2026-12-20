# ทดสอบ (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): หน้ารายจ่ายคลังกลาง เอาปุ่ม คืนราคาครั้งก่อน · ล้างจำนวน · + ลงบิล ออก — บิลเก่าค้างยังขึ้น ใส่สินค้า/แก้ ได้
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-03"
seed = {"inv_items": [{"id": "i1", "name": "ผักบุ้ง", "category": "ผัก", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ls", "def_paid_from": "pool", "sort_order": 1}],
  "inv_categories": [{"id": "c1", "name": "ผัก", "group_id": "g1", "sort_order": 1, "is_active": True}],
  "inv_cat_groups": [{"id": "g1", "name": "ทั่วไป", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
  "inv_bills": [{"id": "b1", "bill_date": D, "amount": 500, "vendor_name": "เจ๊เวิน", "paid_from": "pool", "paid_entity": None, "has_tax_invoice": False}],
  "inv_purchases": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".qtools"); pg.wait_for_timeout(300)
    tools = pg.locator(".qtools").inner_text()
    for t in ["คืนราคาครั้งก่อน", "ล้างจำนวน", "ลงบิล"]:
        check("ไม่มีปุ่ม " + t, pg.locator("button", has_text=t).count() == 0, tools)
    check("ยังมีช่องหาของ", pg.locator(".qtools input").count() == 1)
    w = pg.evaluate("(() => { const i = document.querySelector('.qtools input'), t = document.querySelector('.qtools'); return [i.getBoundingClientRect().width, t.getBoundingClientRect().width]; })()")
    # 21 ธ.ค. 2569: ช่องหาของอยู่แถวเดียวกับปุ่มเรียง (แถบปุ่ม) → กว้างที่เหลือของแถว
    seg = pg.evaluate("(() => document.querySelector('.qtools .segbar').getBoundingClientRect().width)()")
    check("ช่องหาของกว้างเต็มที่เหลือข้างปุ่มเรียง", w[0] + seg + 8 > w[1] * 0.97 and w[0] > w[1] * 0.5, [w, seg])
    body = pg.locator("body").inner_text()
    check("บิลเก่าค้างยังขึ้น", "บิลรอใส่รายละเอียด" in body and "เจ๊เวิน" in body, body[:300])
    check("บิลเก่ายังมี ใส่สินค้า/แก้", pg.locator("button.link", has_text="ใส่สินค้า").count() == 1 and pg.locator("button.link", has_text="แก้").count() >= 1)
    check("ไม่มี error ในหน้า", not errs, errs)
    b.close()
print("ผ่านทั้งหมด" if not fails else f"ไม่ผ่าน {len(fails)} ข้อ"); exit(1 if fails else 0)
