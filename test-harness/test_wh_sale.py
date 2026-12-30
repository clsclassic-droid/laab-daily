# ทดสอบ (30 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:17 · DB 73): ปุ่ม "ขาย" หน้าสต๊อก = ยอดขายของคลังกลาง + แถวคลังกลางหน้าภาพรวม + เงินโอนเข้าบัญชีร้านไม่นับเป็นยอดขายร้าน
import os
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-30"; R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
base = {"category": "ขนม", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 1}
seed = {"inv_items": [dict(base, id="p", name="ถั่วคั่วทราย", unit="ชิ้น"), dict(base, id="w", name="น้ำดื่ม", unit="ขวด", buy_unit="แพ็ค", pack_qty=12, show_pack=True)],
  "inv_categories": [{"id": "c1", "name": "ขนม", "group_id": "g1", "sort_order": 1, "is_active": True}], "inv_cat_groups": [{"id": "g1", "name": "ทั่วไป", "sort_order": 1, "is_active": True, "home_only": False}],
  "stores": [], "inv_purchases": [], "inv_makes": [], "personal_banks": [{"id": "pb1", "name": "เอก", "sort": 0, "is_active": True, "created_at": "2026-12-01"}],
  "inv_moves": [{"id": "s0", "move_date": D, "kind": "sale", "item_id": "p", "qty": 3, "from_loc": "main", "to_loc": None, "source": "wh-sale", "amount": 50, "sale_to": "NS", "personal_bank_id": None, "customer": "ป้าแดง", "note": None, "unit_cost": 17, "unit_vat": 0, "created_at": D + "T01:00:00Z"}]}
def st(e, o, i): return {"entity": e, "out_month": o, "in_month": i, "out_bal": o, "in_bal": i, "pay_id": None, "paid": None, "pay_date": None, "payment_method": None, "note": None, "later_paid": False}
rpc = {"inv_main_stock": [{"item_id": "p", "qty": 650, "avg_cost": 17, "value": 11050}, {"item_id": "w", "qty": 120, "avg_cost": 4, "value": 480}], "inv_loc_stock": [], "inv_last_prices": [],
  "wh_vat_status": [st("NS", 100, 40), st("WH", 65.42, 0)], "wh_overview": [{"entity": "NS", "sales": 1000, "vat_out": 100, "cost": 500, "expense": 0, "line_count": 1}, {"entity": "WH", "sales": 934.58, "vat_out": 65.42, "cost": 850, "expense": 0, "line_count": 6}],
  "wh_overview_ic": [], "wh_buy_cats": [], "wh_sales_series": [{"k": "m", "entity": "NS", "bucket": "2026-11-01", "sales": 5}, {"k": "m", "entity": "NS", "bucket": "2026-12-01", "sales": 7}, {"k": "m", "entity": "WH", "bucket": "2026-12-01", "sales": 1}]}
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".biz"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_selector(".qi.st"); pg.wait_for_timeout(300)
    mv = lambda: pg.evaluate("window.__db.inv_moves")
    card = pg.locator(".qi.st", has_text="ถั่วคั่วทราย").first; card.locator(".qn").click(); pg.wait_for_timeout(200)
    check("มีปุ่มขาย ข้างของเสีย", [x.strip() for x in card.locator(".sta button").all_inner_texts()] == ["ย้าย", "ขาย", "ของเสีย", "ยกเลิก", "ดูประวัติ"], card.locator(".sta button").all_inner_texts())
    card.locator(".stq input").first.fill("50"); card.get_by_role("button", name="ขาย", exact=True).click(); pg.wait_for_timeout(150)
    check("จำนวนที่พิมพ์ไว้ไม่หาย · ไม่มีย้ายไป", card.locator(".stq input").first.input_value() == "50" and card.locator(".stto").count() == 0)
    card.get_by_role("button", name="บันทึกขาย").click(); pg.wait_for_timeout(200); check("ไม่ใส่ราคา ไม่บันทึก", len(mv()) == 1 and "ใส่ราคาขาย" in card.inner_text())
    card.locator("#sale-price").fill("20"); pg.wait_for_timeout(150)
    t = card.locator("#sale-sum").inner_text(); check("สรุป ขาย 1,000 ต้นทุน 850 กำไร 150 VAT 65.42", all(x in t for x in ["1,000.00", "850.00", "150.00", "65.42"]), t)
    pg.screenshot(path="/tmp/th/sale1.png")
    card.locator("#sale-price").fill("10"); pg.wait_for_timeout(100); check("ต่ำกว่าทุน เตือนขาดทุน 350", "ขาดทุน 350.00" in card.locator("#sale-sum").inner_text())
    card.locator("#sale-price").fill("20"); card.locator("#sale-cust").fill("ร้านเจ๊"); card.get_by_role("button", name="บันทึกขาย").click(); pg.wait_for_timeout(500)
    x = mv()[-1]; check("บันทึก sale 50 ชิ้น 1,000 เข้ากองกลาง", (x["kind"], x["qty"], x["amount"], x["sale_to"], x["from_loc"], x["to_loc"], x["customer"], x["personal_bank_id"]) == ("sale", 50, 1000, "pool", "main", None, "ร้านเจ๊", None), x)
    card.locator(".qn").click(); pg.wait_for_timeout(150); check("เปิดใหม่ กลับเป็นย้าย", card.get_by_role("button", name="ย้าย", exact=True).count() == 1 and card.locator("#sale-price").count() == 0)
    card.locator(".qn").click()
    w = pg.locator(".qi.st", has_text="น้ำดื่ม").first; w.locator(".qn").click(); pg.wait_for_timeout(150); w.get_by_role("button", name="ขาย", exact=True).click()
    w.locator(".stq input").first.fill("2"); w.locator("#sale-price").fill("60"); w.locator("#sale-pay").select_option("ME:pb1"); w.get_by_role("button", name="บันทึกขาย").click(); pg.wait_for_timeout(500)
    x = mv()[-1]; check("ขายเป็นแพ็ค เก็บ 24 ขวด 120 บาท บัญชีส่วนตัว", (x["qty"], x["amount"], x["sale_to"], x["personal_bank_id"]) == (24, 120, "ME", "pb1"), x)
    s = pg.locator("#wh-sales"); t = s.inner_text(); check("ตารางขายวันนี้ 3 รายการ รวม 1,170", "(3 รายการ)" in t and "1,170.00" in t and "บัญชีร้านก๋วยเตี๋ยว" in t and "เงินสด กองกลาง" in t, t)
    check("ไม่ปนตารางย้าย", "(0 รายการ)" in pg.locator(".card", has_text="ย้าย / ของเสีย วันนี้").last.inner_text())
    s.locator("tr", has_text="ป้าแดง").get_by_role("button", name="แก้").click(); pg.wait_for_timeout(200)
    card.locator("#sale-cust").fill("ป้าดำ"); card.get_by_role("button", name="บันทึกที่แก้").click(); pg.wait_for_timeout(500)
    x = [m for m in mv() if m["id"] == "s0"][0]; check("แก้ชื่อลูกค้า ยอด 50 ไม่เพี้ยน", (x["amount"], x["qty"], x["customer"], x["sale_to"]) == (50, 3, "ป้าดำ", "NS"), x)
    s.locator("tr", has_text="ป้าดำ").get_by_role("button", name="ลบ").click(); pg.wait_for_timeout(400); check("ลบได้", all(m["id"] != "s0" for m in mv()))
    pg.locator("#wh-sales").scroll_into_view_if_needed(); pg.screenshot(path="/tmp/th/sale2.png")
    card.locator(".qn").click(); pg.wait_for_timeout(150); card.get_by_role("button", name="ดูประวัติ").click(); pg.wait_for_timeout(400)
    check("ประวัติขึ้น ขาย", "ขาย ร้านเจ๊ · 1,000.00 บ." in card.inner_text(), card.inner_text())
    pg.goto(pg.url.replace("tab=stock", "tab=ov")); pg.wait_for_selector("text=กำไรหลังหัก VAT"); pg.wait_for_timeout(500)
    r = pg.locator("table.grid tr", has_text="คลังกลาง (ขายตรง)").inner_text(); check("ภาพรวม คลังกลาง ขาย 1,000 ต้นทุน 850 ก่อน 150 VAT 65.42 หลัง 84.58", all(x in r for x in ["1,000.00", "850.00", "150.00", "65.42", "84.58"]), r)
    pg.locator("#sales-chart").get_by_role("button", name="รายเดือน").click(); pg.wait_for_timeout(200)
    check("กราฟมีปุ่มคลังกลาง · ทุกร้านยังเริ่ม พ.ย.", pg.locator("#sales-chart").get_by_role("button", name="คลังกลาง").count() == 1 and "พ.ย." in (pg.locator(".sc-plot").get_attribute("aria-label") or ""))
    pg.goto(pg.url.replace("tab=ov", "tab=fixed")); pg.wait_for_selector("#vat-card table"); check("ภ.พ.30 กลุ่มก๋วยเตี๋ยวรวมคลังกลาง 125.42", "125.42" in pg.locator("#vat-card tr.vat-head").first.inner_text())
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:4]); b.close()
src = open(R + "/laab-daily-entry-v17.jsx", encoding="utf-8").read(); check("หน้าร้านไม่ลบใบ wh_sale_in", "wh_sale_in)" in [l for l in src.split("\n") if l.startswith("const NON_DAY_SOURCES")][0])
check("การ์ดยอดโอนหักเงินคลังกลางออก", '"wh_sale_in"' in open(R + "/shared/bank-extra.js", encoding="utf-8").read())
print("ผ่านทั้งหมด" if not fails else f"ไม่ผ่าน {len(fails)} ข้อ"); raise SystemExit(1 if fails else 0)
