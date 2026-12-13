# ทดสอบ: ช่อง "คนล้างถ้วยวันนี้" หน้าร้านก๋วยเตี๋ยว (14 ธ.ค. 2569) — คนล้างได้ +100 (wash_amount) · ย้ายคนได้ · จำคนล่าสุด · หน้าร้านลาบไม่มี
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def emp(i, n, r=360, ent="NS"): return {"id": i, "entity": ent, "name": n, "pay_type": "daily", "rate": r, "is_active": True}
seed = {"employees": [emp("s1", "น้าศรี"), emp("p1", "พี่ป้อม"), emp("n1", "นุ้ย"), emp("l1", "ก้อง", 600, "LS")],
  "staff_attendance": [{"id": "old", "entity": "NS", "work_date": "2026-12-11", "employee_id": "s1", "amount": 460, "wash_amount": 100, "extra_amount": 0, "deduct_amount": 0, "deferred": False, "advance_deducted": 0}],
  "staff_wage_payments": [], "staff_advances": [], "payroll_months": [], "journal_entries": [], "journal_lines": [], "cash_counts": [],
  "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "NS", "grab_commission_pct": 30}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def row(pg, n): return pg.locator(".wrow", has=pg.locator(".wname", has_text=re.compile("^" + n + "$"))).first
def inp(pg, n, lab): return row(pg, n).locator(f"input[aria-label='{lab}']")
def A(pg): return {a["employee_id"]: a for a in pg.evaluate("window.__db")["staff_attendance"] if a["work_date"] == D and a["entity"] == "NS"}
def j6010(pg):
    d = pg.evaluate("window.__db"); E = {e["id"] for e in d["journal_entries"] if e["entity"] == "NS" and e["entry_date"] == D}
    return sum(l["debit"] for l in d["journal_lines"] if l["entry_id"] in E and l["account_code"] == "6010-NS")
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/ns.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("text=ค่าแรงคนงาน", timeout=15000); pg.wait_for_timeout(500)
    if not pg.locator(".wcard").count(): pg.locator("button.chead", has_text="ค่าแรงคนงาน").click()
    pg.wait_for_selector(".wcard")
    sel = pg.locator("select[aria-label='คนล้างถ้วยวันนี้']")
    check("ร้านก๋วยเตี๋ยว มีช่องคนล้างถ้วย · ตั้งเป็นคนล้างล่าสุด (น้าศรี) 100", sel.count() == 1 and sel.input_value() == "s1" and pg.locator("input[aria-label='ค่าล้างถ้วย']").input_value() == "100")
    check("ยังไม่ติ๊ก → เตือนน้าศรียังไม่ได้ติ๊กมา", "ยังไม่ได้ติ๊กมา" in pg.inner_text(".wcard"))
    for n in ["น้าศรี", "พี่ป้อม", "นุ้ย"]: row(pg, n).locator("input[type=checkbox]").check()
    check("น้าศรีติ๊กมา → จ่าย 460 + ป้ายล้างถ้วย", (inp(pg, "น้าศรี", "จ่าย").input_value(), row(pg, "น้าศรี").locator(".wwtag").count()) == ("460", 1))
    check("คนอื่นจ่าย 360", inp(pg, "นุ้ย", "จ่าย").input_value() == "360")
    sel.select_option("n1")
    check("เปลี่ยนเป็นนุ้ย → นุ้ย 460 · น้าศรี 360", (inp(pg, "นุ้ย", "จ่าย").input_value(), inp(pg, "น้าศรี", "จ่าย").input_value()) == ("460", "360"))
    inp(pg, "พี่ป้อม", "ค่าแรงพิเศษ").fill("100")
    check("พิเศษพี่ป้อมแยกจากล้างถ้วย → 460", inp(pg, "พี่ป้อม", "จ่าย").input_value() == "460")
    check("รวม 1,280", "1,280" in pg.inner_text(".wsum"), pg.inner_text(".wsum"))
    pg.locator(".wsave").click(); pg.wait_for_timeout(2500)
    a = A(pg)
    check("บันทึก: นุ้ย amount 460 wash 100 · น้าศรี 360 wash 0 · ป้อม extra 100 wash 0",
          ((a["n1"]["amount"], a["n1"]["wash_amount"]), (a["s1"]["amount"], a["s1"]["wash_amount"]), (a["p1"]["amount"], a["p1"]["extra_amount"], a["p1"]["wash_amount"])) == ((460, 100), (360, 0), (460, 100, 0)), a)
    check("ใบบัญชี 6010 = 1,280", j6010(pg) == 1280, j6010(pg))
    check("หลังบันทึก ยังเลือกนุ้ย", sel.input_value() == "n1")
    # ย้ายกลับให้น้าศรีโดยไม่แตะอย่างอื่น → บันทึก
    sel.select_option("s1"); pg.locator(".wsave").click(); pg.wait_for_timeout(2500)
    a = A(pg)
    check("ย้ายกลับน้าศรี: น้าศรี 460/100 · นุ้ย 360/0 · ป้อมคงเดิม 460", ((a["s1"]["amount"], a["s1"]["wash_amount"]), (a["n1"]["amount"], a["n1"]["wash_amount"]), a["p1"]["amount"]) == ((460, 100), (360, 0), 460), a)
    check("ใบบัญชี 6010 ยัง 1,280", j6010(pg) == 1280, j6010(pg))
    # ไม่มีคนล้าง
    sel.select_option(""); pg.locator(".wsave").click(); pg.wait_for_timeout(2500)
    a = A(pg); check("ไม่มีคนล้าง → น้าศรี 360 · 6010 = 1,180", (a["s1"]["amount"], a["s1"]["wash_amount"], j6010(pg)) == (360, 0, 1180), (a, j6010(pg)))
    check("บันทึกวันนี้ไม่มีคนล้าง → โหลดใหม่ยังเป็นไม่มีคนล้าง", sel.input_value() == "")
    # ติ๊กออกคนล้าง → บันทึกไม่ได้
    sel.select_option("n1"); row(pg, "นุ้ย").locator("input[type=checkbox]").uncheck(); pg.locator(".wsave").click(); pg.wait_for_timeout(800)
    check("คนล้างไม่ได้ติ๊กมา → ขึ้นเตือน ไม่บันทึก", "ล้างถ้วยแต่ยังไม่ได้ติ๊กมา" in pg.inner_text("body") and A(pg)["n1"]["wash_amount"] == 0)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.locator(".wcard").screenshot(path="/tmp/th/ns_wash_phone.png")
    real = [e for e in errs if "Warning:" not in e]
    check("ไม่มี error ในหน้า", not real, real[:5]); b.close()
    b, pg, errs = open_page(p, seed, {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("text=ค่าแรงคนงาน", timeout=15000); pg.wait_for_timeout(500)
    if not pg.locator(".wcard").count(): pg.locator("button.chead", has_text="ค่าแรงคนงาน").click()
    pg.wait_for_selector(".wcard")
    check("หน้าร้านลาบ ไม่มีช่องคนล้างถ้วย", pg.locator(".wwash").count() == 0); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
