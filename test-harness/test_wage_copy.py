# ทดสอบ (15 ธ.ค. 2569): ☐ เหมือนเมื่อวาน + "รวมฝาก" — การ์ดค่าแรงหน้าร้านก๋วยเตี๋ยว (โค้ดเดียวกับร้านลาบ)
import re
from playwright.sync_api import sync_playwright
from common import *
D, Y = "2026-12-12", "2026-12-10"   # วันที่ 11 ไม่มีเช็คชื่อ → ต้องไปเอาวันที่ 10
def emp(i, n, r=360): return {"id": i, "entity": "NS", "name": n, "pay_type": "daily", "rate": r, "is_active": True}
def att(i, e, amt, x=0, h=0, wa=0, dep=False, note=None): return {"id": i, "entity": "NS", "work_date": Y, "employee_id": e, "amount": amt, "extra_amount": x, "deduct_amount": h, "wash_amount": wa, "deferred": dep, "advance_deducted": 0, "note": note}
seed = {"employees": [emp("s1", "น้าศรี"), emp("p1", "พี่ป้อม"), emp("n1", "นุ้ย"), emp("k1", "เสือ", 350), emp("e1", "พี่เอ๋", 600)],
  # วันที่ 10: น้าศรีมา +พิเศษ 50 +ล้างถ้วย 100 ฝากหมด · พี่ป้อมจ่ายครบ · นุ้ยฝาก จ่าย 200 · เสือไม่มา แต่มารับเงิน 300 · พี่เอ๋ (ค่าแรงตอนนั้น 570) จ่ายครบ
  "staff_attendance": [att("a1", "s1", 510, x=50, wa=100, dep=True, note="OT"), att("a2", "p1", 360), att("a3", "n1", 360, dep=True), att("a5", "e1", 570)],
  "staff_wage_payments": [{"id": "w1", "entity": "NS", "pay_date": Y, "employee_id": "n1", "amount": 200, "note": "เช็คชื่อ"}],
  "staff_advances": [{"id": "v1", "entity": "NS", "advance_date": Y, "employee_id": "k1", "amount": 300, "payment_method": "cash", "note": "เช็คชื่อ (รับเงินวันไม่มา)"}],
  "payroll_months": [], "journal_entries": [], "journal_lines": [], "cash_counts": [],
  "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "NS", "grab_commission_pct": 30}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def row(pg, n): return pg.locator(".wrow", has=pg.locator(".wname", has_text=re.compile("^" + n + "$"))).first
def v(pg, n, lab): return row(pg, n).locator(f"input[aria-label='{lab}']").input_value()
def on(pg, n): return row(pg, n).locator("input[type=checkbox]").is_checked()
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/ns.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("text=ค่าแรงคนงาน", timeout=15000); pg.wait_for_timeout(500)
    if not pg.locator(".wcard").count(): pg.locator("button.chead", has_text="ค่าแรงคนงาน").click()
    pg.wait_for_selector(".wcard")
    cp = pg.locator(".wcopy")
    check("มีช่อง เหมือนเมื่อวาน (10 ธ.ค.) — ข้ามวันที่ไม่มีเช็คชื่อ", cp.count() == 1 and "10 ธ.ค." in cp.inner_text(), cp.inner_text() if cp.count() else "")
    row(pg, "พี่ป้อม").locator("input[type=checkbox]").check()   # กรอกค้างไว้ก่อนติ๊ก
    cp.locator("input").check(); pg.wait_for_timeout(200)
    check("น้าศรี: มา · พิเศษ 50 · ฝาก (จ่าย 0) · หมายเหตุ OT", on(pg, "น้าศรี") and v(pg, "น้าศรี", "ค่าแรงพิเศษ") == "50" and v(pg, "น้าศรี", "จ่าย") == "0" and v(pg, "น้าศรี", "หมายเหตุ") == "OT",
          (v(pg, "น้าศรี", "ค่าแรงพิเศษ"), v(pg, "น้าศรี", "จ่าย")))
    check("คนล้างถ้วย = น้าศรี 100", pg.locator("select[aria-label='คนล้างถ้วยวันนี้']").input_value() == "s1")
    check("พี่ป้อม: จ่ายครบ 360", on(pg, "พี่ป้อม") and v(pg, "พี่ป้อม", "จ่าย") == "360")
    check("นุ้ย: จ่ายบางส่วน 200", on(pg, "นุ้ย") and v(pg, "นุ้ย", "จ่าย") == "200", v(pg, "นุ้ย", "จ่าย"))
    check("เสือ: ไม่มา · ไม่คัดลอกรับเงิน", not on(pg, "เสือ") and v(pg, "เสือ", "รับเงิน") == "")
    check("พี่เอ๋: จ่ายครบ = ค่าแรงวันนี้ 600 (ไม่ใช่ 570 ของวันนั้น)", v(pg, "พี่เอ๋", "จ่าย") == "600", v(pg, "พี่เอ๋", "จ่าย"))
    check("ยังไม่บันทึก", not [a for a in pg.evaluate("window.__db")["staff_attendance"] if a["work_date"] == D])
    cp.locator("input").uncheck(); pg.wait_for_timeout(200)
    check("เอาติ๊กออก → กลับเป็นก่อนติ๊ก (พี่ป้อมติ๊กไว้ คนอื่นไม่มา)", on(pg, "พี่ป้อม") and not on(pg, "น้าศรี") and not on(pg, "นุ้ย"))
    cp.locator("input").check(); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="บันทึกเช็คชื่อ").click(); pg.wait_for_timeout(1200)
    A = {a["employee_id"]: a for a in pg.evaluate("window.__db")["staff_attendance"] if a["work_date"] == D}
    check("บันทึกแล้ว 4 คน", set(A) == {"s1", "p1", "n1", "e1"}, sorted(A))
    if "s1" in A: check("น้าศรี 360+50+100 = 510 ฝาก", A["s1"]["amount"] == 510 and A["s1"]["deferred"] and A["s1"]["wash_amount"] == 100, A["s1"])
    pay = [w for w in pg.evaluate("window.__db")["staff_wage_payments"] if w["pay_date"] == D]
    check("นุ้ย จ่าย 200 → ฝาก (แถวจ่าย 200)", "n1" in A and A["n1"]["deferred"] and [w["amount"] for w in pay if w["employee_id"] == "n1"] == [200], (A.get("n1"), pay))
    check("ยอดฝากขึ้นว่า รวมฝาก 1,020 (เมื่อวาน 510 + วันนี้ 510)", "รวมฝาก 1,020" in row(pg, "น้าศรี").inner_text(), row(pg, "น้าศรี").inner_text())
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
