# ทดสอบ: ลำดับพนักงาน ▲▼ + ยอด "ฝาก" ในบรรทัดสรุปการ์ดค่าแรง (15 ธ.ค. 2569) — ร้านลาบ · ซัน/เกด · โรงลูกชิ้น · คลังกลาง
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def emp(i, n, so, ent, r=400): return {"id": i, "entity": ent, "name": n, "pay_type": "daily", "rate": r, "is_active": True, "sort_order": so}
# ลำดับในฐานข้อมูล: ค(10) ก(20) ข(30) · ง ยังไม่มีลำดับ (ท้าย)
def emps(ent): return [emp("e1", "ก", 20, ent), emp("e2", "ข", 30, ent), emp("e3", "ค", 10, ent), emp("e4", "ง", None, ent)]
def sos(pg, ent): return {e["name"]: e.get("sort_order") for e in pg.evaluate("window.__db")["employees"] if e["entity"] == ent}
BASE = {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_entries": [], "journal_lines": []}

with sync_playwright() as p:
    # ── ร้านลาบ (LS) ──
    seed = {**BASE, "employees": emps("LS"), "payroll_months": [], "cash_counts": [], "daily_sales": [], "daily_purchases": [],
            "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}]}
    b, pg, errs = open_page(p, seed, {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("text=ค่าแรงคนงาน", timeout=15000); pg.wait_for_timeout(500)
    if not pg.locator(".wcard").count(): pg.locator("button.chead", has_text="ค่าแรงคนงาน").click()
    pg.wait_for_selector(".wcard")
    names = lambda: [x.inner_text() for x in pg.locator(".wcard .wname").all()]
    check("LS เรียงตามลำดับ ค ก ข ง", names() == ["ค", "ก", "ข", "ง"], names())
    pg.locator(".wrow", has=pg.locator(".wname", has_text=re.compile("^ก$"))).locator("input[type=checkbox]").check()
    pg.locator(".wrow", has=pg.locator(".wname", has_text=re.compile("^ข$"))).locator("input[type=checkbox]").check()
    pg.locator(".wrow", has=pg.locator(".wname", has_text=re.compile("^ก$"))).locator(".wdep").click()
    pg.locator(".wrow", has=pg.locator(".wname", has_text=re.compile("^ข$"))).locator("input[aria-label='จ่าย']").fill("150")
    foot = pg.locator(".wsum").inner_text()
    check("LS ฝาก = 400 (ก ฝากทั้งวัน) + 250 (ข จ่าย 150) = 650", "ฝาก 650" in foot, foot)
    check("LS ฝาก สีเขียว", pg.locator(".wsdep").evaluate("e => getComputedStyle(e).color") == "rgb(21, 128, 61)")
    pg.get_by_role("button", name="จัดการพนักงาน").click()
    check("LS ▲ แถวแรกกดไม่ได้ · ▼ แถวท้ายกดไม่ได้", pg.get_by_label("เลื่อนขึ้น ค").is_disabled() and pg.get_by_label("เลื่อนลง ง").is_disabled())
    pg.get_by_label("เลื่อนลง ค").click(); pg.wait_for_timeout(500)
    check("LS ▼ ค → ก ค ข ง (การ์ดด้านบนเปลี่ยนตาม)", names() == ["ก", "ค", "ข", "ง"], names())
    check("LS ฐานข้อมูล ก10 ค20 ข30 ง40", sos(pg, "LS") == {"ก": 10, "ค": 20, "ข": 30, "ง": 40}, sos(pg, "LS"))
    pg.get_by_label("เลื่อนขึ้น ง").click(); pg.wait_for_timeout(500)
    check("LS ▲ ง → ก ค ง ข", names() == ["ก", "ค", "ง", "ข"], names())
    check("LS ติ๊ก/ฝาก ที่กรอกไว้ยังอยู่หลังย้าย", "ฝาก 650" in pg.locator(".wsum").inner_text())
    check("LS ไม่มี error", not errs, errs); b.close()

    # ── ซัน (GBS) ──
    seed = {**BASE, "employees": emps("GBS")}
    b, pg, errs = open_page(p, seed, {}, "/gb/index.html?d=" + D + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=ลูกชิ้นปิ้ง"); pg.get_by_role("button", name="รายจ่าย", exact=True).click()
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(300)
    names = lambda: [x.inner_text() for x in pg.locator(".wage-name").all()]
    check("GB เรียง ค ก ข ง", names() == ["ค", "ก", "ข", "ง"], names())
    r = pg.locator(".wage-row", has=pg.locator(".wage-name", has_text=re.compile("^ก$"))); r.locator("input[type=checkbox]").check(); r.locator(".wage-dep").click()
    foot = pg.get_by_text("รวมค่าแรงวันนี้").inner_text()
    check("GB ฝาก 400", "ฝาก 400" in foot, foot)
    pg.get_by_role("button", name="จัดการพนักงาน").click()
    pg.get_by_label("เลื่อนลง ค").click(); pg.wait_for_timeout(800)
    check("GB ▼ ค → ก ค ข ง", names() == ["ก", "ค", "ข", "ง"], names())
    check("GB ที่ติ๊ก/ฝากไว้ยังอยู่หลังย้าย", "ฝาก 400" in pg.get_by_text("รวมค่าแรงวันนี้").inner_text())
    check("GB ฐานข้อมูล ก10 ค20 ข30 ง40", sos(pg, "GBS") == {"ก": 10, "ค": 20, "ข": 30, "ง": 40}, sos(pg, "GBS"))
    check("GB ไม่มี error", not errs, errs); b.close()

    # ── โรงลูกชิ้น (FT) ──
    seed = {**BASE, "employees": emps("FT")}
    b, pg, errs = open_page(p, seed, {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(500)
    check("FT เรียง ค ก ข ง", names() == ["ค", "ก", "ข", "ง"], names())
    r = pg.locator(".wage-row", has=pg.locator(".wage-name", has_text=re.compile("^ข$"))); r.locator("input[type=checkbox]").check(); r.locator(".wage-dep").click()
    foot = pg.get_by_text("รวมค่าแรงวันนี้").inner_text()
    check("FT ฝาก 400", "ฝาก 400" in foot, foot)
    pg.get_by_role("button", name="จัดการพนักงาน").click()
    pg.get_by_label("เลื่อนขึ้น ข").click(); pg.wait_for_timeout(800)
    check("FT ▲ ข → ค ข ก ง", names() == ["ค", "ข", "ก", "ง"], names())
    check("FT ที่ติ๊ก/ฝากไว้ยังอยู่หลังย้าย", "ฝาก 400" in pg.get_by_text("รวมค่าแรงวันนี้").inner_text())
    check("FT ฐานข้อมูล ค10 ข20 ก30 ง40", sos(pg, "FT") == {"ค": 10, "ข": 20, "ก": 30, "ง": 40}, sos(pg, "FT"))
    check("FT ไม่มี error", not errs, errs); b.close()

    # ── คลังกลาง ตารางค่าแรง (NS) ──
    seed = {**BASE, "employees": emps("NS"), "cash_counts": [], "payroll_months": []}
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=wage&wg=NS&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".wg-wrap table", timeout=15000); pg.wait_for_timeout(300)
    hdr = lambda: [t for t in pg.locator(".wg-wrap table thead").inner_text().split() if t in "กขคง"]
    check("WH หัวตารางเรียง ค ก ข ง", hdr() == ["ค", "ก", "ข", "ง"], hdr())
    pg.get_by_role("button", name="จัดการพนักงาน").click()
    pg.get_by_label("เลื่อนลง ข").click(); pg.wait_for_timeout(800)
    check("WH ▼ ข → ค ก ง ข", hdr() == ["ค", "ก", "ง", "ข"], hdr())
    check("WH ฐานข้อมูล ค10 ก20 ง30 ข40", sos(pg, "NS") == {"ค": 10, "ก": 20, "ง": 30, "ข": 40}, sos(pg, "NS"))
    check("WH ไม่มี error", not errs, errs); b.close()

print("\nสรุป: " + ("ผ่านทั้งหมด" if not fails else "ไม่ผ่าน %d ข้อ" % len(fails)))
