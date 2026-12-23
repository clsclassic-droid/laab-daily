# ทดสอบ (23 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): หน้าซัน/เกด ปุ่ม ซัน | เกด อยู่ขวาสุดแถวเดียวกับเมนู
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-16"
def it(i, n, cat, unit, prod=False, ft=None): return {"id": i, "name": n, "category": cat, "unit": unit, "is_produced": prod, "is_active": True, "tier": 1, "sort_order": 1, "ft_product_id": ft, "carries_over": True}
seed = {"inv_items": [it("s1", "ลูกชิ้นเนื้อปิ้ง", "ลูกชิ้นปิ้ง", "ไม้", True), it("k1", "โคขุนย่าง", "ค่าแคปหมู ถั่ว ขนม ของหวาน โคขุนย่าง", "ไม้"),
                      it("w1", "น้ำดื่ม", "ค่าเครื่องดื่ม(ไม่มีแอลกอฮอล์)", "ขวด"), it("c1", "โค้ก", "ค่าเครื่องดื่ม(ไม่มีแอลกอฮอล์)", "ขวด")],
        "inv_sale_items": [], "inv_moves": [], "inv_counts": [], "daily_sales": [], "cash_counts": [], "items": [], "daily_purchases": [], "profiles": [],
        "ft_sales": [], "ft_products": [], "journal_entries": [], "journal_lines": [], "inv_purchases": [], "employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/gb/index.html?d=" + D + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=บันทึกการย้ายของ")
    seg, tabs = pg.locator(".seg.shop"), pg.locator(".tabrow .tabs")
    check("เมนูย้ายของ ไม่มีปุ่มสลับร้าน", seg.count() == 0)
    tab = lambda n: tabs.get_by_role("button", name=n, exact=True)
    for w in (774, 1280, 390):
        pg.set_viewport_size({"width": w, "height": 1000}); t = "จอ %d: " % w
        ys = []
        for n in ["ขาย", "รายจ่าย", "สรุป", "สินค้า"]:
            tab(n).click(); pg.wait_for_timeout(250)
            a, s = tabs.bounding_box(), seg.bounding_box(); ys.append(round(a["y"]))
            if w > 560: check(t + n + " แถวเดียวกัน อยู่ขวา", s["y"] >= a["y"] - 1 and s["y"] + s["height"] <= a["y"] + a["height"] + 1 and s["x"] >= tab("สินค้า").bounding_box()["x"] + tab("สินค้า").bounding_box()["width"], (a, s))
            else: check(t + n + " อยู่แถวบน ไม่ทับ", s["y"] + s["height"] <= a["y"] + 1, (a, s))
        check(t + "เมนูไม่ขยับ", len(set(ys)) == 1, ys)
        check(t + "หน้าไม่ล้นจอ", pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        tab("ขาย").click(); pg.wait_for_timeout(250)
        seg.get_by_text("เกด").click(); pg.wait_for_timeout(300); check(t + "สลับไปเกด", "นับของ เกด" in pg.locator("body").inner_text() and "GBK" in pg.url)
        pg.screenshot(path="/tmp/th/gb_tabrow_%d.png" % w)
        seg.get_by_text("ซัน").click(); pg.wait_for_timeout(300); check(t + "สลับกลับซัน", "นับของ ซัน" in pg.locator("body").inner_text())
    check("ไม่มี error", not [e for e in errs if "ERR_FAILED" not in e], errs[:2]); b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
