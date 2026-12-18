# ทดสอบ (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 03:23): หน้ารายจ่ายคลังกลาง "เงินโอน" → "โอนจากบัญชี<ร้าน>" ตาม คชจ.ของ (คลังกลาง = ร้านที่เลือก)
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-18"
seed = {"inv_items": [{"id": "i1", "name": "เส้นบะหมี่", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ns", "def_paid_from": "transfer", "sort_order": 1},
                      {"id": "i2", "name": "ผักชี", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "transfer", "def_paid_entity": "LS", "sort_order": 2},
                      {"id": "i3", "name": "พริกแดง", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 3}],
        "inv_categories": [{"id": "c1", "name": "ค่าเส้น", "group_id": "g1", "sort_order": 1, "is_active": True}],
        "inv_cat_groups": [{"id": "g1", "name": "วัตถุดิบ", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
        "inv_purchases": [{"id": "p1", "purchase_date": D, "item_id": "i1", "qty": 35, "unit_price": 46, "amount": 1610, "for_loc": "ns", "paid_from": "transfer", "paid_entity": "NS", "created_at": "2026-12-18T10:00:00Z"},
                          {"id": "p2", "purchase_date": D, "item_id": "i3", "qty": 5, "unit_price": 30, "amount": 150, "for_loc": "ls", "paid_from": "transfer", "paid_entity": "LS", "created_at": "2026-12-18T10:00:00Z"},
                          {"id": "p3", "purchase_date": D, "item_id": "i3", "qty": 2, "unit_price": 30, "amount": 60, "for_loc": "ns", "paid_from": "transfer", "paid_entity": "NS", "created_at": "2026-12-18T11:00:00Z"}]}
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".qct"); pg.wait_for_timeout(300)
    if not pg.locator(".qi", has_text="เส้นบะหมี่").count(): pg.click(".qct:has-text('ค่าเส้น')"); pg.wait_for_timeout(300)
    def opt(name):
        r = pg.locator(".qi", has_text=name).first
        if not r.locator(".qopt").count(): r.locator(".qn").click(); pg.wait_for_timeout(200)
        return r.locator(".qopt select").nth(1).locator("option[value='transfer']").inner_text()
    t1 = opt("เส้นบะหมี่"); check("ก๋วยเตี๋ยว → โอนจากบัญชีร้านก๋วยเตี๋ยว", t1 == "โอนจากบัญชีร้านก๋วยเตี๋ยว", t1)
    t2 = opt("ผักชี"); check("คลังกลาง เลือกร้านลาบ → โอนจากบัญชีร้านลาบ", t2 == "โอนจากบัญชีร้านลาบ", t2)
    t = pg.locator(".qi", has_text="พริกแดง").first.inner_text()
    check("หลายรายการ: บรรทัดบอก โอนจากบัญชีร้านลาบ / โอนจากบัญชีร้านก๋วยเตี๋ยว", "โอนจากบัญชีร้านลาบ" in t and "โอนจากบัญชีร้านก๋วยเตี๋ยว" in t and "เงินโอน" not in t, t)
    body = pg.inner_text("body")
    check("ตารางยอดซื้อ หัวคอลัมน์ โอนจากบัญชีร้าน · ไม่มีคำว่าเงินโอน", "โอนจากบัญชีร้าน" in body and "เงินโอน" not in body, [l for l in body.split("\n") if "โอน" in l][:8])
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5])
    b.close()
print("FAILS:", fails) if fails else print("ALL PASS")
if fails: raise SystemExit(1)
