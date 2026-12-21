# ทดสอบ (21 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): ฟอร์ม "ทำของ" จำร่างในเครื่อง — สลับแท็บ/โหลดหน้าใหม่ แล้วข้อมูลยังอยู่
#   รวมชื่อสินค้าที่พิมพ์ค้าง (ยังไม่มีในรายการ) · ยกเลิก = ลบร่าง · ปุ่ม "เก็บไว้ที่" เป็นแถบปุ่ม .segbar (ไม่ใช่แคปซูลม่วง)
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-21"
it = lambda i, n, u: {"id": i, "name": n, "unit": u, "category": "ค่าเครื่องปรุง/ของแห้ง", "is_active": True, "tier": 1, "def_for_loc": "ns", "sort_order": 1}
seed = {"inv_items": [it("wat", "น้ำดื่ม", "ขวด"), it("msg", "ชูรส", "ถุง")], "inv_categories": [], "inv_cat_groups": [], "stores": [],
        "inv_makes": [], "inv_moves": []}
rpc = {"inv_main_stock": [{"item_id": "wat", "qty": 468, "value": 2808, "avg_cost": 6}, {"item_id": "msg", "qty": 48, "value": 5268, "avg_cost": 109.75}],
       "inv_loc_stock": [], "inv_last_prices": [], "wh_make_save": [], "wh_make_delete": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def state(card):
    return {"q": card.locator(".mkrow input").first.input_value(),
            "qty": card.locator("label.mkrow", has_text="ได้").locator("input").input_value(),
            "to": card.locator(".segbar button.on").inner_text(),
            "maker": card.locator("label.mkrow", has_text="คนทำ").locator("input").input_value(),
            "inq": card.locator(".mkin input.num").first.input_value()}
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".mkcard"); pg.wait_for_timeout(300)
    card = pg.locator(".mkcard")
    card.locator("button", has_text="+ ทำของ").click(); pg.wait_for_timeout(200)
    card.locator(".mkrow input").first.fill("น้ำจิ้มเปรี้ยว"); pg.wait_for_timeout(150)
    check("พิมพ์ชื่อที่ไม่มี → ไม่พบ", "ไม่พบ" in card.inner_text())
    card.locator("label.mkrow", has_text="ได้").locator("input").fill("19")
    check("เก็บไว้ที่ เป็นแถบปุ่ม .segbar ไม่มีแคปซูล .chip", card.locator(".mkrow .segbar button").count() == 3 and card.locator(".mkrow .chip").count() == 0)
    card.locator(".segbar button", has_text="คลังกลาง").click()
    card.locator("label.mkrow", has_text="คนทำ").locator("input").fill("พี่หนึ่ง")
    card.locator(".mkin input").first.fill("น้ำดื่ม"); pg.wait_for_timeout(150)
    card.locator(".mkhits .chip", has_text="น้ำดื่ม").first.click(); pg.wait_for_timeout(150)
    card.locator(".mkin input.num").first.fill("9"); pg.wait_for_timeout(200)
    want = {"q": "น้ำจิ้มเปรี้ยว", "qty": "19", "to": "คลังกลาง", "maker": "พี่หนึ่ง", "inq": "9"}
    check("กรอกครบ", state(card) == want, state(card))
    pg.locator("nav.tabs button", has_text="สินค้า").click(); pg.wait_for_timeout(300)
    check("แท็บสินค้า ไม่มีการ์ดทำของ", pg.locator(".mkcard").count() == 0)
    pg.locator("nav.tabs button", has_text="สต๊อก").click(); pg.wait_for_selector(".mkcard .mkform"); pg.wait_for_timeout(300)
    check("สลับแท็บกลับมา → ข้อมูลยังอยู่ครบ (รวมชื่อที่พิมพ์ค้าง)", state(card) == want, state(card))
    pg.reload(); pg.wait_for_selector(".mkcard .mkform"); pg.wait_for_timeout(300)
    card = pg.locator(".mkcard")
    check("โหลดหน้าใหม่ → ข้อมูลยังอยู่ครบ", state(card) == want, state(card))
    card.locator("button", has_text="ยกเลิก").click(); pg.wait_for_timeout(200)
    pg.reload(); pg.wait_for_selector(".mkcard"); pg.wait_for_timeout(300)
    check("กดยกเลิก → ร่างหาย (เปิดใหม่ไม่มีฟอร์ม)", pg.locator(".mkcard .mkform").count() == 0)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5])
    b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
