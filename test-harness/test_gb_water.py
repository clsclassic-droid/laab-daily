# ทดสอบ (16 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): หน้าลูกชิ้นปิ้ง เมนูย้ายของ + น้ำดื่ม — เฉพาะ คลังกลาง ↔ ซัน/เกด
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
def names(pg): return [x.strip() for x in pg.locator("table.mvq td:first-child").all_inner_texts()]
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/gb/index.html?d=" + D + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=บันทึกการย้ายของ"); pg.wait_for_timeout(300)
    sel = pg.locator("label", has_text="จาก").locator("select").first
    to = pg.locator("label", has_text="ไป").locator("select").first
    sel.select_option("main"); pg.wait_for_timeout(200); to.select_option("gbs"); pg.wait_for_timeout(200)
    n = names(pg)
    check("คลังกลาง → ซัน: มีน้ำดื่ม + โคขุนย่าง · ไม่มีโค้ก", "น้ำดื่ม" in n and "โคขุนย่าง" in n and "โค้ก" not in n, n)
    pg.locator("table.mvq tr", has_text="น้ำดื่ม").locator("input").fill("12")
    pg.get_by_role("button", name="บันทึก", exact=True).click(); pg.wait_for_timeout(600)
    mv = [m for m in pg.evaluate("window.__db")["inv_moves"] if m["item_id"] == "w1"]
    check("บันทึก → inv_moves น้ำดื่ม 12 main→gbs", len(mv) == 1 and (mv[0]["from_loc"], mv[0]["to_loc"], mv[0]["qty"]) == ("main", "gbs", 12), mv)
    to.select_option("gbk"); pg.wait_for_timeout(200)
    check("คลังกลาง → เกด: มีน้ำดื่ม", "น้ำดื่ม" in names(pg))
    sel.select_option("gbs"); pg.wait_for_timeout(200); to.select_option("gbk"); pg.wait_for_timeout(200)
    check("ซัน → เกด: ไม่มีน้ำดื่ม", "น้ำดื่ม" not in names(pg), names(pg))
    sel.select_option("factory"); pg.wait_for_timeout(200)
    check("โรงงาน → ...: ไม่มีน้ำดื่ม", "น้ำดื่ม" not in names(pg), names(pg))
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
