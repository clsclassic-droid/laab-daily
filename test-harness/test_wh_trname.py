# ทดสอบ หน้ารายจ่ายคลังกลาง ช่องใช้เงิน "โอน" + เลือกบัญชี (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:33 · แทนแบบ 03:23)
#  · ตัวเลือกชื่อ "โอน" · เลือกโอนแล้วมีช่องบัญชี ร้านลาบ/ก๋วยเตี๋ยว/ซัน/เกด/ส่วนตัว · ค่าตั้งต้น = ร้านตาม คชจ.ของ
#  · เลือกบัญชีร้านอื่น → paid_entity ร้านนั้น · ส่วนตัว → paid_entity null · รายการเดิมโอนส่วนตัว โชว์ "บัญชีส่วนตัว"
#  · บรรทัดสินค้าหลายรายการบอก "โอนจากบัญชี…"
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-18"
seed = {"inv_items": [{"id": "i1", "name": "เส้นบะหมี่", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ns", "def_paid_from": "transfer", "def_paid_entity": "LS", "sort_order": 1},
                      {"id": "i2", "name": "ผักชี", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "transfer", "def_paid_entity": "LS", "sort_order": 2},
                      {"id": "i3", "name": "พริกแดง", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 3},
                      {"id": "i4", "name": "คอย่าง", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ls", "def_paid_from": "transfer", "sort_order": 4}],
        "inv_categories": [{"id": "c1", "name": "ค่าเส้น", "group_id": "g1", "sort_order": 1, "is_active": True}],
        "inv_cat_groups": [{"id": "g1", "name": "วัตถุดิบ", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
        "inv_purchases": [{"id": "p2", "purchase_date": D, "item_id": "i3", "qty": 5, "unit_price": 30, "amount": 150, "for_loc": "ls", "paid_from": "transfer", "paid_entity": "LS", "created_at": "2026-12-18T10:00:00Z"},
                          {"id": "p3", "purchase_date": D, "item_id": "i3", "qty": 2, "unit_price": 30, "amount": 60, "for_loc": "ns", "paid_from": "transfer", "paid_entity": None, "created_at": "2026-12-18T11:00:00Z"},
                          {"id": "p4", "purchase_date": D, "item_id": "i4", "qty": 2, "unit_price": 276, "amount": 552, "for_loc": "ls", "paid_from": "transfer", "paid_entity": None, "created_at": "2026-12-18T11:00:00Z"}]}
def P(pg, i): return next((x for x in pg.evaluate("window.__db")["inv_purchases"] if x["id"] == i), None)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".qct"); pg.wait_for_timeout(300)
    if not pg.locator(".qi", has_text="เส้นบะหมี่").count(): pg.click(".qct:has-text('ค่าเส้น')"); pg.wait_for_timeout(300)
    def row(name):
        r = pg.locator(".qi", has_text=name).first
        if not r.locator(".qopt").count(): r.locator(".qn").click(); pg.wait_for_timeout(200)
        return pg.locator(".qi", has_text=name).first
    r1 = row("เส้นบะหมี่")
    pay = r1.locator("select[aria-label='ใช้เงิน'], .qopt select").nth(1)
    check("ตัวเลือกชื่อ โอน", pay.locator("option[value='transfer']").inner_text() == "โอน", pay.locator("option[value='transfer']").inner_text())
    acc = r1.locator("select[aria-label='โอนจากบัญชี']")
    check("มีช่องเลือกบัญชี 5 ตัว", acc.count() == 1 and acc.locator("option").count() == 5, acc.count())
    check("ค่าตั้งต้น ก๋วยเตี๋ยว → บัญชีร้านก๋วยเตี๋ยว (ไม่เอาค่าเก่า LS)", acc.input_value() == "NS", acc.input_value())
    r2 = row("ผักชี"); a2 = r2.locator("select[aria-label='โอนจากบัญชี']")
    check("คลังกลาง → ค่าตั้งต้นจากค่าปกติสินค้า (ร้านลาบ) · ไม่มีช่องร้านซ้ำ", a2.input_value() == "LS" and r2.locator(".qopt select").count() == 3, (a2.input_value(), r2.locator(".qopt select").count()))
    # กรอกเส้นบะหมี่ โอนจากบัญชีร้านลาบ
    r1 = row("เส้นบะหมี่"); r1.locator("select[aria-label='โอนจากบัญชี']").select_option("LS"); pg.wait_for_timeout(200)
    q = r1.locator(".qm input").first; q.fill("35"); q.blur(); pg.wait_for_timeout(200)
    r1 = row("เส้นบะหมี่"); pr = r1.locator(".qm input").nth(1); pr.fill("46"); pr.blur(); pg.wait_for_timeout(700)
    x = [y for y in pg.evaluate("window.__db")["inv_purchases"] if y["item_id"] == "i1"]
    check("บันทึก: for_loc ns · โอน · paid_entity LS (ร้านลาบโอนแทน = ตั้งหนี้ที่ฐานข้อมูล)", len(x) == 1 and (x[0]["for_loc"], x[0]["paid_from"], x[0]["paid_entity"], x[0]["amount"]) == ("ns", "transfer", "LS", 1610), x)
    r1 = row("เส้นบะหมี่"); r1.locator("select[aria-label='โอนจากบัญชี']").select_option("ME"); pg.wait_for_timeout(700)
    x = [y for y in pg.evaluate("window.__db")["inv_purchases"] if y["item_id"] == "i1"]
    check("เปลี่ยนเป็นบัญชีส่วนตัว → paid_entity null", x and x[0]["paid_entity"] is None, x)
    r4 = row("คอย่าง")
    check("รายการเดิมโอนส่วนตัว → ช่องบัญชีขึ้น บัญชีส่วนตัว", r4.locator("select[aria-label='โอนจากบัญชี']").input_value() == "ME", r4.locator("select[aria-label='โอนจากบัญชี']").input_value())
    t = pg.locator(".qi", has_text="พริกแดง").first.inner_text()
    check("หลายรายการ: โอนจากบัญชีร้านลาบ / โอนจากบัญชีส่วนตัว", "โอนจากบัญชีร้านลาบ" in t and "โอนจากบัญชีส่วนตัว" in t, t)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5])
    b.close()
print("FAILS:", fails) if fails else print("ALL PASS")
if fails: raise SystemExit(1)
