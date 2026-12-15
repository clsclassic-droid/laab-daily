# ทดสอบ (15 ธ.ค. 2569): ☐ เหมือนเมื่อวาน + "รวมฝาก" — การ์ดค่าแรงซัน (GBS) และโรงลูกชิ้น (FT)
import re
from playwright.sync_api import sync_playwright
from common import *
D, Y = "2026-12-12", "2026-12-10"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def seed(ent):
    def emp(i, n, r): return {"id": i, "entity": ent, "name": n, "pay_type": "daily", "rate": r, "is_active": True}
    def att(i, e, amt, x=0, dep=False, note=None): return {"id": i, "entity": ent, "work_date": Y, "employee_id": e, "amount": amt, "extra_amount": x, "deduct_amount": 0, "deferred": dep, "advance_deducted": 0, "note": note}
    return {"employees": [emp("a", "ก", 400), emp("b", "ข", 400), emp("c", "ค", 450)],
      "staff_attendance": [att("t1", "a", 450, x=50, dep=True, note="OT"), att("t2", "b", 400)],
      "staff_wage_payments": [], "staff_advances": [{"id": "v1", "entity": ent, "advance_date": Y, "employee_id": "c", "amount": 100, "payment_method": "cash", "note": "เช็คชื่อ (รับเงินวันไม่มา)"}],
      "journal_entries": [], "journal_lines": []}
def run(pg, tag):
    row = lambda n: pg.locator(".wage-row", has=pg.locator(".wage-name", has_text=re.compile("^" + n + "$"))).first
    v = lambda n, lab: row(n).locator(f"input[aria-label='{lab}']").input_value()
    on = lambda n: row(n).locator("input[type=checkbox]").first.is_checked()
    cp = pg.locator(".wage-copy")
    check(tag + " มีช่อง เหมือนเมื่อวาน (10 ธ.ค.)", cp.count() == 1 and "10 ธ.ค." in cp.inner_text(), cp.inner_text() if cp.count() else "")
    cp.locator("input").check(); pg.wait_for_timeout(200)
    check(tag + " ก: มา · พิเศษ 50 · ฝาก · หมายเหตุ OT", on("ก") and v("ก", "ค่าแรงพิเศษ") == "50" and v("ก", "จ่าย") == "0" and v("ก", "หมายเหตุ") == "OT")
    check(tag + " ข: จ่ายครบ 400", on("ข") and v("ข", "จ่าย") == "400")
    check(tag + " ค: ไม่มา · ไม่คัดลอกรับเงิน", not on("ค") and v("ค", "รับเงิน") == "")
    cp.locator("input").uncheck(); pg.wait_for_timeout(200)
    check(tag + " เอาติ๊กออก → ไม่มีใครมา", not on("ก") and not on("ข"))
    cp.locator("input").check(); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="บันทึกเช็คชื่อ").click(); pg.wait_for_timeout(1500)
    A = {a["employee_id"]: a for a in pg.evaluate("window.__db")["staff_attendance"] if a["work_date"] == D}
    check(tag + " บันทึก ก 450 ฝาก · ข 400", set(A) == {"a", "b"} and A["a"]["amount"] == 450 and A["a"]["deferred"] and A["b"]["amount"] == 400 and not A["b"]["deferred"], A)
    check(tag + " รวมฝาก 900", "รวมฝาก 900" in row("ก").inner_text(), row("ก").inner_text())
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed("GBS"), {}, "/gb/index.html?d=" + D + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=ลูกชิ้นปิ้ง"); pg.get_by_role("button", name="รายจ่าย", exact=True).click()
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(600)
    run(pg, "ซัน:")
    real = [e for e in errs if "Warning:" not in e]; check("ซัน ไม่มี error", not real, real[:5]); b.close()
    b, pg, errs = open_page(p, seed("FT"), {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(600)
    run(pg, "โรงลูกชิ้น:")
    real = [e for e in errs if "Warning:" not in e]; check("โรงลูกชิ้น ไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
