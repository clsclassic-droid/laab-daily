# ทดสอบ (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:31 · DB 60): การ์ดยอดโอนนับ จ่าย VAT + คชจ.คงที่ที่จ่ายโอน (ตามวันที่โอน)
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def me(i, amt, how, pd, per="2027-01", ent="NS", code="6110"):
    return {"id": i, "entity": ent, "period": per, "account_code": f"{code}-{ent}", "amount": amt, "payment_method": how, "is_closed": False, "pay_date": pd}
def je(i, d, st, desc, lines): return {"id": i, "entity": "LS", "entry_date": d, "voucher_no": "V" + i, "description": desc, "source_type": st, "source_id": None,
                                       "journal_lines": [{"account_code": a, "debit": dr, "credit": cr} for a, dr, cr in lines]}
def seed(cash, mon, jes): return {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [],
            "cash_counts": cash, "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}],
            "journal_entries": jes, "monthly_expenses": mon}
def laab(p, d, cash, mon, jes, close=None):
    b, pg, errs = open_page(p, seed(cash, mon, jes), {}, "/test-harness/laab.html?d=" + d, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(700)
    if close:
        el = pg.locator("#bank-close"); el.click(); el.fill(close); pg.locator("body").click(position={"x": 5, "y": 5}); pg.wait_for_timeout(400)
    return b, pg, errs
prev = lambda d: {"id": "c0", "entity": "LS", "count_date": d, "bank_close": 10000, "counted_cash": 0}
with sync_playwright() as p:
    D = "2027-01-14"
    jes = [je("1", D, "vat_payment", "จ่าย VAT (ภ.พ.30) 2026-12", [("2200-LS", 5000, 0), ("1020-LS", 0, 5000)]),
           je("2", D, "monthly_expense", "ค่าใช้จ่ายรายเดือน", [("6110-LS", 700, 0), ("1020-LS", 0, 700)]),
           je("3", D, "wh_pay", "จ่ายแทน: ซื้อ ตับหมู (พี่ผึ้ง)", [("3010-LS", 100, 0), ("1020-LS", 0, 100)])]
    mon = [me("a", 700, "transfer", D, ent="LS"), me("b", 999, "cash", None, ent="LS", code="6120"), me("c", 888, "transfer", "2027-01-05", ent="LS", code="6130"), me("d", 777, "transfer", D, ent="NS")]
    b, pg, errs = laab(p, D, [prev("2027-01-13")], mon, jes, "9000")
    t = pg.locator("#bank-card").inner_text()
    check("9000−10000+5000 VAT+700 คชจ.+100 ซื้อ = 4,800 (ไม่นับใบสิ้นเดือนซ้ำ)", "4,800" in pg.locator("#bank-card .cashsum").inner_text(), t)
    check("โชว์แถว VAT และ คชจ.คงที่", pg.locator(".bankextra").count() == 2 and "จ่าย VAT" in t and "คชจ.คงที่ เดือน 2027-01" in t, t)
    check("ช่องเงินโอน 4,800", pg.locator("#r-transfer").input_value() == "4,800", pg.locator("#r-transfer").input_value())
    pg.screenshot(path="/tmp/th/extra_ls.png", full_page=True)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:4]); b.close()
    # สิ้นเดือน: ไม่มีวันที่โอน = นับวันนี้ · มีวันที่โอนแล้ว (วันอื่น) = ไม่นับซ้ำ
    E = "2027-01-31"
    b, pg, errs = laab(p, E, [prev("2027-01-30")], [me("a", 700, "transfer", None, ent="LS"), me("c", 888, "transfer", "2027-01-05", ent="LS", code="6130")], [], "10000")
    check("สิ้นเดือน นับเฉพาะที่ไม่มีวันที่โอน = 700", "700" in pg.locator("#bank-card .cashsum").inner_text() and "ยังไม่ใส่วันที่โอน" in pg.locator("#bank-card").inner_text() and "1,588" not in pg.locator("#bank-card").inner_text(), pg.locator("#bank-card").inner_text())
    b.close()
    # ล็อกแล้ว มีจ่าย VAT เพิ่มทีหลัง → เตือน ไม่เขียนทับ
    locked = {"id": "c1", "entity": "LS", "count_date": D, "bank_close": 11000, "opening_cash": 0, "counted_cash": 0, "is_locked": True}
    s = seed([prev("2027-01-13"), locked], [], jes[:1]); s["daily_sales"] = [{"id": "s1", "entity": "LS", "sale_date": D, "channel": "transfer", "amount": 1000}]
    b, pg, errs = open_page(p, s, {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(900)
    amt = [x for x in pg.evaluate("window.__db")["daily_sales"] if x["channel"] == "transfer"][0]["amount"]
    check("วันล็อก: เตือนไม่ตรง + ยอดเดิมไม่ถูกแก้", "ไม่ตรงกับที่คิดได้" in pg.locator("#bank-card").inner_text() and amt == 1000, (pg.locator("#bank-card").inner_text(), amt))
    b.close()
    # เกด
    g = {"inv_items": [], "inv_sale_items": [], "inv_moves": [], "inv_counts": [], "daily_sales": [], "items": [], "daily_purchases": [], "profiles": [], "ft_sales": [], "ft_products": [],
         "inv_purchases": [], "journal_lines": [], "journal_entries": [], "employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "personal_banks": [],
         "cash_counts": [{"id": "g0", "entity": "GBK", "count_date": "2027-01-13", "bank_close": 1000, "is_closed": True}], "monthly_expenses": [me("k", 300, "transfer", D, ent="GBK")]}
    b, pg, errs = open_page(p, g, {}, "/gb/index.html?e=GBK&ent=GBK&tab=sell&d=" + D, "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_timeout(1200)
    if not pg.locator("#bank-card").count():
        for n in ("เกด", "ขาย"):
            x = pg.get_by_role("button", name=n, exact=True)
            if x.count(): x.first.click(); pg.wait_for_timeout(600)
    pg.locator("#bank-card tr", has_text="ปลายงวด").locator("input").fill("1500"); pg.wait_for_timeout(400)
    t = pg.locator("#bank-card").inner_text()
    check("เกด 1500−1000+300 = 800", "คชจ.คงที่ เดือน 2027-01" in t and "800" in pg.locator("#bank-card .bk-total").first.inner_text(), t)
    real = [e for e in errs if "Warning:" not in e]; check("เกด ไม่มี error", not real, real[:4]); b.close()
    # หน้า คชจ.คงที่: แตะ โอน → ใส่วันที่เลือกให้ · แก้วันได้ · กลับเป็นสด = ล้าง
    w = {"accounts": [{"code": "6110-NS", "name": "ค่าเช่า", "entity": "NS"}, {"code": "6120-NS", "name": "ค่าไฟ", "entity": "NS"}], "monthly_expenses": [me("m1", 5000, "cash", None)], "fixed_subs": [], "fixed_sub_amounts": [], "home_fixed": []}
    b, pg, errs = open_page(p, w, {}, "/wh/index.html?tab=fixed&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.set_viewport_size({"width": 1100, "height": 900}); pg.wait_for_selector("text=คชจ.คงที่ เดือน"); pg.wait_for_timeout(500)
    row = lambda: pg.evaluate("window.__db.monthly_expenses[0]")
    check("สด = ไม่มีช่องวันที่", pg.locator(".fxpd").count() == 0)
    pg.locator(".fxpay select").first.select_option("NS"); pg.wait_for_timeout(500)   # DB 62: ป้ายเป็นช่องเลือกบัญชี
    check("แตะโอน → วันที่โอน = วันที่เลือก", row()["payment_method"] == "transfer" and row()["pay_date"] == D and pg.locator(".fxpd input").count() == 1, row())
    pg.screenshot(path="/tmp/th/extra_wh.png")
    pg.locator(".fxpd input").fill("2027-02-03"); pg.wait_for_timeout(500)
    check("แก้วันที่โอนได้", row()["pay_date"] == "2027-02-03", row())
    pg.set_viewport_size({"width": 390, "height": 800}); pg.wait_for_timeout(400); pg.screenshot(path="/tmp/th/extra_wh_m.png")
    pg.locator(".fxpay select").first.select_option("cash"); pg.wait_for_timeout(500)
    check("กลับเป็นสด → ล้างวันที่", row()["payment_method"] == "cash" and row()["pay_date"] is None, row())
    real = [e for e in errs if "Warning:" not in e and "rpc" not in e]; check("คชจ.คงที่ ไม่มี error", not real, real[:4]); b.close()
print("ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: %s" % fails)
raise SystemExit(1 if fails else 0)
