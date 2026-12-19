# ทดสอบ (19 ธ.ค. 2569 บอสหนึ่ง "ก" แก้เลย): หน้าสต๊อก "ย้ายจาก" ร้านอื่น → inv_purchases ic ราคาทุนเฉลี่ย · หน้ารายจ่ายซ่อน "เอาจากร้านอื่น" ของที่มีสต๊อก
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-19"
def item(i, n, cat, loc, unit="ขวด"): return {"id": i, "name": n, "category": cat, "unit": unit, "is_active": True, "tier": 1, "def_for_loc": loc, "def_paid_from": "pool", "sort_order": 1}
seed = {"inv_items": [dict(item("i1", "โค้ก", "เครื่องดื่ม", "main"), shop_count="daily"), item("i2", "ข้าวสวย", "ข้าว", "ls", "หม้อ"), item("i3", "ชูรส", "เครื่องดื่ม", "main", "ถุง")],
  "inv_categories": [{"id": f"c{n}", "name": c, "group_id": "g1", "sort_order": n, "is_active": True} for n, c in enumerate(["เครื่องดื่ม", "ข้าว"])],
  "inv_cat_groups": [{"id": "g1", "name": "ทั่วไป", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [], "inv_purchases": [], "inv_moves": []}
rpc = {"inv_main_stock": [{"item_id": "i1", "qty": 312, "avg_cost": 8.3766, "value": 2613}, {"item_id": "i3", "qty": 62, "avg_cost": 109.763, "value": 6805}],
  "inv_loc_stock": [{"item_id": "i1", "location": "main", "qty": 312}, {"item_id": "i1", "location": "ns", "qty": 30}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def chips(pg, label): return [x.strip() for x in pg.locator(".stto", has_text=label).first.locator("button").all_inner_texts()]
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".biz"); pg.evaluate("localStorage.removeItem('wh-biz')"); pg.reload(); pg.wait_for_selector(".biz"); pg.wait_for_timeout(300)
    pg.locator(".qi.st .qn", has_text="โค้ก").first.click(); pg.wait_for_timeout(200)
    check("มีแถว ย้ายจาก ครบ", chips(pg, "ย้ายจาก") == ["คลังกลาง", "ร้านลาบ", "ก๋วยเตี๋ยว", "โรงลูกชิ้น", "ซัน", "เกด"], chips(pg, "ย้ายจาก"))
    check("ค่าตั้งต้น คลังกลาง", pg.locator(".stto", has_text="ย้ายจาก").locator("button.on").inner_text() == "คลังกลาง")
    check("จากคลังกลาง ย้ายไปมีบ้าน", "บ้าน" in chips(pg, "ย้ายไป"))
    fr = lambda: pg.locator(".stfrom").inner_text()
    check("คลังกลางมี 312 ขวด", "คลังกลางมี 312 ขวด" in fr(), fr())
    pg.locator(".stto", has_text="ย้ายจาก").locator("button", has_text="ก๋วยเตี๋ยว").click(); pg.wait_for_timeout(150)
    to = chips(pg, "ย้ายไป")
    check("จากก๋วยเตี๋ยว: ย้ายไปไม่มีบ้าน/ก๋วยเตี๋ยว", "บ้าน" not in to and "ก๋วยเตี๋ยว" not in to and "ร้านลาบ" in to, to)
    check("ไม่มีปุ่มของเสียตอนย้ายจากร้าน", pg.get_by_role("button", name="ของเสีย", exact=True).count() == 0)
    check("ก๋วยเตี๋ยวมี 30 ขวด", "ร้านก๋วยเตี๋ยวมี 30 ขวด" in fr(), fr())
    pg.locator(".stq input").fill("40"); pg.wait_for_timeout(150)
    check("ใส่เกิน เตือน เกินที่มี (30)", "เกินที่มี (30)" in fr(), fr())
    pg.locator(".stto", has_text="ย้ายจาก").locator("button", has_text="ซัน").click(); pg.wait_for_timeout(150)
    check("ซันไม่มี", "ซันไม่มี" in fr(), fr())
    pg.locator(".stto", has_text="ย้ายจาก").locator("button", has_text="ก๋วยเตี๋ยว").click(); pg.wait_for_timeout(150)
    pg.locator(".stq input").fill("14"); pg.wait_for_timeout(150)
    check("14 ไม่เกิน ไม่เตือน", "เกินที่มี" not in fr(), fr())
    t = pg.locator(".qopt.sto").inner_text()
    check("บอกยอดค้าง ร้านลาบค้างก๋วยเตี๋ยว 117.32", "ร้านลาบค้างร้านก๋วยเตี๋ยว 117.32" in t and "คลังกลางไม่ลด" in t, t)
    pg.get_by_role("button", name="ย้าย", exact=True).click(); pg.wait_for_timeout(400)
    db = pg.evaluate("window.__db")
    x = db.get("inv_purchases", [])
    ok = len(x) == 1 and x[0]["paid_from"] == "ic" and x[0]["paid_entity"] == "NS" and x[0]["for_loc"] == "ls" and abs(x[0]["unit_price"] - 8.38) < 1e-9 and abs(x[0]["amount"] - 117.32) < 1e-9 and x[0]["qty"] == 14
    check("บันทึกเป็น inv_purchases ic NS→ls ราคาทุน 8.38", ok, x)
    check("ไม่ได้สร้าง inv_moves", not db.get("inv_moves"), db.get("inv_moves"))
    tb = pg.locator(".card", has_text="ย้าย / ของเสีย วันนี้").inner_text()
    check("ตารางวันนี้ขึ้น ร้านก๋วยเตี๋ยว → ร้านลาบ", "ร้านก๋วยเตี๋ยว → ร้านลาบ" in tb and "(1 รายการ)" in tb, tb)
    pg.locator(".card", has_text="ย้าย / ของเสีย วันนี้").get_by_role("button", name="ลบ").click(); pg.wait_for_timeout(400)
    check("ลบได้", not pg.evaluate("window.__db").get("inv_purchases"))
    pg.locator(".qi.st .qn", has_text="ชูรส").first.click(); pg.wait_for_timeout(200)
    pg.locator(".stto", has_text="ย้ายจาก").locator("button", has_text="ก๋วยเตี๋ยว").click(); pg.wait_for_timeout(150)
    pg.locator(".stq input").fill("999"); pg.wait_for_timeout(150)
    check("ชูรส จากก๋วยเตี๋ยว: ไม่ได้นับสต๊อก ไม่เตือนเกิน", "ร้านก๋วยเตี๋ยว: ไม่ได้นับสต๊อก" in fr() and "เกิน" not in fr(), fr())
    # หน้ารายจ่าย
    pg.goto(pg.url.replace("tab=stock", "tab=buy")); pg.wait_for_selector(".biz"); pg.wait_for_timeout(300)
    for c in pg.locator(".qct").all():
        c.click(); pg.wait_for_timeout(100)
    def opts(n):
        r = pg.locator(".qi", has_text=n).first; r.locator(".qn").click(); pg.wait_for_timeout(150)
        return r.locator("select").nth(1).locator("option").all_inner_texts()
    o1 = opts("โค้ก"); check("รายจ่าย: โค้ก (มีสต๊อก) ไม่มี เอาจากร้านอื่น", "เอาจากร้านอื่น" not in o1 and "กองกลาง" in o1, o1)
    o2 = opts("ข้าวสวย"); check("รายจ่าย: ข้าวสวย ยังมี เอาจากร้านอื่น", "เอาจากร้านอื่น" in o2, o2)
    check("ไม่มี error ในหน้า", not errs, errs)
    b.close()
print("ผ่านทั้งหมด" if not fails else f"ไม่ผ่าน {len(fails)} ข้อ"); exit(1 if fails else 0)
