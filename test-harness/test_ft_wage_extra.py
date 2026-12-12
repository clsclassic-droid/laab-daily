# ทดสอบ: การ์ดค่าแรง FT — ข้อความ (500/วัน) ข้างชื่อ + ช่อง "ค่าแรงพิเศษ" (amount = ค่าแรง + พิเศษ · extra_amount แยกเก็บ)
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def emp(i, n, r): return {"id": i, "entity": "FT", "name": n, "rate": r, "is_active": True}
seed = {"employees": [emp("e1", "ก", 500), emp("e2", "ข", 700), emp("e3", "ค", 450)],
  "staff_attendance": [], "staff_wage_payments": [], "staff_advances": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def db(pg, t): return [r for r in pg.evaluate("window.__db")[t] if r.get("work_date", r.get("pay_date", r.get("advance_date"))) == D]
def row(pg, n): return pg.locator("table").first.locator("tbody tr", has=pg.locator("td:first-child .wage-name", has_text=re.compile("^" + n + "$"))).first
def payrow(pg, n): return pg.locator("tr.wage-pay", has_text=re.compile("^" + n + " จ่ายวันนี้"))
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(400)
    check("หัวตารางมีคอลัมน์ พิเศษ", "พิเศษ" in pg.locator("table").first.locator("thead").inner_text())
    check("ข้างชื่อ ก แสดง (500/วัน)", row(pg, "ก").locator(".wage-rate").inner_text() == "(500/วัน)", row(pg, "ก").locator("td").first.inner_text())
    check("ข้างชื่อ ข แสดง (700/วัน)", row(pg, "ข").locator(".wage-rate").inner_text() == "(700/วัน)")
    for n in "กขค": row(pg, n).locator("input[type=checkbox]").check()
    # ก: พิเศษ 100 จ่ายแล้ว → ช่องจ่ายใส่ 600 ให้ = จ่ายครบ
    row(pg, "ก").locator("input[aria-label=ค่าแรงพิเศษ]").fill("100")
    row(pg, "ก").locator("button", has_text="จ่ายแล้ว").click()
    v = payrow(pg, "ก").locator("input").input_value(); t = payrow(pg, "ก").inner_text()
    check("ก พิเศษ 100: ช่องจ่ายใส่ 600 ให้ · จ่ายครบ", v == "600" and "จ่ายครบ" in t, (v, t))
    # ข: พิเศษ 200 จ่ายแค่ 700 → เข้ายอดฝาก 200
    row(pg, "ข").locator("input[aria-label=ค่าแรงพิเศษ]").fill("200")
    row(pg, "ข").locator("button", has_text="จ่ายแล้ว").click(); payrow(pg, "ข").locator("input").fill("700")
    check("ข จ่าย 700 จาก 900: เข้ายอดฝาก 200", "เข้ายอดฝาก 200" in payrow(pg, "ข").inner_text(), payrow(pg, "ข").inner_text())
    # ค: ไม่มีพิเศษ ฝากไว้
    row(pg, "ค").locator("button", has_text="ฝากไว้").click()
    check("รวมวันนี้ 1,950 (พิเศษ 300)", "1,950" in pg.locator("tfoot").inner_text() and "พิเศษ 300" in pg.locator("tfoot").inner_text(), pg.locator("tfoot").inner_text())
    pg.locator("button.save").click(); pg.wait_for_timeout(800)
    att = {a["employee_id"]: a for a in db(pg, "staff_attendance")}
    check("ก: amount 600 · extra 100 · ไม่ฝาก", (att["e1"]["amount"], att["e1"]["extra_amount"], att["e1"]["deferred"]) == (600, 100, False), att.get("e1"))
    check("ข: amount 900 · extra 200 · ฝาก + จ่าย 700", (att["e2"]["amount"], att["e2"]["extra_amount"], att["e2"]["deferred"]) == (900, 200, True)
          and [x["amount"] for x in db(pg, "staff_wage_payments") if x["employee_id"] == "e2"] == [700], (att.get("e2"), db(pg, "staff_wage_payments")))
    check("ค: amount 450 · extra 0", (att["e3"]["amount"], att["e3"]["extra_amount"]) == (450, 0), att.get("e3"))
    # โหลดใหม่แล้วแยกค่าแรง/พิเศษกลับถูก
    a = row(pg, "ก").locator("td").nth(2).locator("input").input_value(); x = row(pg, "ก").locator("input[aria-label=ค่าแรงพิเศษ]").input_value()
    check("โหลดใหม่ ก: ค่าแรง 500 · พิเศษ 100", (a, x) == ("500", "100"), (a, x))
    check("คอลัมน์ยอดฝาก ข = 200", row(pg, "ข").locator("td").nth(4).inner_text().strip() == "200", row(pg, "ข").locator("td").nth(4).inner_text())
    # บันทึกซ้ำ ไม่เปลี่ยน
    pg.locator("button.save").click(); pg.wait_for_timeout(800)
    att2 = {a["employee_id"]: (a["amount"], a["extra_amount"]) for a in db(pg, "staff_attendance")}
    check("บันทึกซ้ำ ยอดเดิม", att2 == {"e1": (600, 100), "e2": (900, 200), "e3": (450, 0)}, att2)
    check("ไม่มี error ในหน้า", not errs, errs[:3]); pg.screenshot(path="/tmp/th/wage_extra.png", full_page=True); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
