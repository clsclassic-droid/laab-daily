# ทดสอบ (19 ธ.ค. 2569 บอสหนึ่ง "ข" แก้เลย): หน้ารายจ่ายคลังกลาง โชว์ยอดคงเหลือใต้ชื่อสินค้า
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-18"
def item(i, n, cat, loc, unit="ชิ้น"): return {"id": i, "name": n, "category": cat, "unit": unit, "is_active": True, "tier": 1, "def_for_loc": loc, "def_paid_from": "pool", "sort_order": 1}
seed = {"inv_items": [item("i1", "พุดดิ้ง", "ขนม", "gbk", "ถ้วย"), item("i2", "ถุงร้อน", "บรรจุ", "main"), item("i3", "ไม้เสียบ", "บรรจุ", "gbs"),
                      item("i4", "ผักบุ้ง", "ผัก", "ls"), item("i5", "ค่าซ่อมรถ", "ซ่อม", "ls", "ครั้ง"), item("i6", "น้ำดื่ม", "บรรจุ", "main", "ขวด")],
  "inv_categories": [{"id": f"c{n}", "name": c, "group_id": "g1", "sort_order": n, "is_active": True, "is_service": c == "ซ่อม"} for n, c in enumerate(["ขนม", "บรรจุ", "ผัก", "ซ่อม"])],
  "inv_cat_groups": [{"id": "g1", "name": "ทั่วไป", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
  "inv_counts": [{"id": "k1", "location": "gbs", "kind": "close", "count_date": D, "item_id": "i1", "qty": 0}], "inv_purchases": []}
rpc = {"inv_main_stock": [{"item_id": "i1", "qty": 12, "avg_cost": 25, "value": 300}, {"item_id": "i2", "qty": 0, "avg_cost": 1, "value": 0}, {"item_id": "i3", "qty": 0, "avg_cost": 1, "value": 0}, {"item_id": "i6", "qty": 0, "avg_cost": 1, "value": 0}],
  "inv_loc_stock": [{"item_id": "i1", "location": "main", "qty": 12}, {"item_id": "i1", "location": "gbk", "qty": 5}, {"item_id": "i1", "location": "gbs", "qty": 3},
                    {"item_id": "i3", "location": "gbs", "qty": 40}, {"item_id": "i6", "location": "main", "qty": -2}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def chip(pg, t): return pg.locator(".biz button", has_text=t).first
def line(pg, n):
    r = pg.locator(".qi", has_text=n).first
    return r.locator(".qstk").inner_text() if r.locator(".qstk").count() else None
def openall(pg):
    for c in pg.locator(".qct").all():
        c.click(); pg.wait_for_timeout(100)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".biz"); pg.evaluate("localStorage.removeItem('wh-biz')"); pg.reload(); pg.wait_for_selector(".biz"); pg.wait_for_timeout(300)
    openall(pg)
    t = line(pg, "พุดดิ้ง")
    check("ทุกกิจการ: พุดดิ้ง คลังกลาง ซัน เกด + หน่วย", t and "คลังกลาง 12" in t and "เกด 5" in t and "ซัน 3" in t and "เกด 5 ถ้วย" in t, t)
    check("ซันปิดยอดแล้ว เกดยังไม่ปิด", t and "เกด 5 ถ้วย (ยังไม่ปิดยอด)" in t and "ซัน 3 ถ้วย (ยัง" not in t, t)
    t = line(pg, "ถุงร้อน"); check("ของคลังกลางเป็น 0 ทุกที่ = หมด สีแดง", t == "หมด" and pg.locator(".qi", has_text="ถุงร้อน").locator(".qstk .red").count() == 1, t)
    t = line(pg, "ไม้เสียบ"); check("คลังกลางหมด แต่ซันมี", t and "คลังกลาง หมด" in t and "ซัน 40" in t, t)
    check("ติดลบตัวแดง", pg.locator(".qi", has_text="น้ำดื่ม").locator(".qstk .red.b").count() == 1)
    check("ผักไม่เคยมีสต๊อก ไม่ขึ้น", line(pg, "ผักบุ้ง") is None)
    check("หมวดค่าบริการ ไม่ขึ้น", line(pg, "ค่าซ่อมรถ") is None)
    chip(pg, "ซัน").click(); pg.wait_for_timeout(300)
    if pg.locator(".qi").count() == 0: openall(pg)
    t = line(pg, "พุดดิ้ง")
    if t is None:  # พุดดิ้ง (คชจ.ของ เกด) อาจไม่อยู่ในปุ่มซัน
        t = line(pg, "ไม้เสียบ"); check("ปุ่มซัน: ไม้เสียบ คลังกลาง + ซัน", t and "ซัน 40" in t and "เกด" not in t, t)
    else:
        check("ปุ่มซัน: พุดดิ้ง เฉพาะคลังกลาง + ซัน", "คลังกลาง 12" in t and "ซัน 3" in t and "เกด" not in t, t)
    check("ไม่มี error ในหน้า", not errs, errs)
    b.close()
print("ผ่านทั้งหมด" if not fails else f"ไม่ผ่าน {len(fails)} ข้อ"); exit(1 if fails else 0)
