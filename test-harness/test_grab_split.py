# ทดสอบ (20 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 03:39 · DB 52): ยอด Grab ตามรอบร้าน 16:00–04:00
#  ยอดรอบ D = อีเมล(D) − หลังเที่ยงคืน(D−1) + หลังเที่ยงคืน(D) · วันก่อน 19 ธ.ค. หลังเที่ยงคืน = 0 · กรอกได้แม้ล็อกวัน · ลงบัญชีรายได้ Grab
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def seed(cc):
    return {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [],
            "cash_counts": cc, "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 0}],
            "journal_entries": []}
def fill(pg, sel, v):
    el = pg.locator(sel); el.click(); el.fill(v); pg.locator("body").click(position={"x": 5, "y": 5}); pg.wait_for_timeout(300)
def grab_sale(db, d):
    s = [x for x in db["daily_sales"] if x["sale_date"] == d and x["channel"] == "grab"]; return s[0]["amount"] if s else None
with sync_playwright() as p:
    # 1) วันแรก 19 ธ.ค.: เมื่อวาน (18) ก่อนเริ่มใช้ = 0
    b, pg, errs = open_page(p, seed([]), {}, "/test-harness/laab.html?d=2026-12-19", "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#grab-split", timeout=15000); pg.wait_for_timeout(500)
    t = pg.locator("#grab-split").inner_text()
    check("19 ธ.ค. มีกล่อง Grab ตามรอบร้าน + เตือนยังไม่กรอก", "ยังไม่ได้กรอกยอดอีเมล" in t and "ก่อนเริ่มใช้ = 0" in t, t)
    check("ช่องเงินแกร๊ปอ่านอย่างเดียว", pg.locator("#r-grab").get_attribute("readonly") is not None)
    fill(pg, "#g-email", "5200"); fill(pg, "#g-after", "640")
    check("ช่องเงินแกร๊ป = 5,840", pg.locator("#r-grab").input_value() == "5,840", pg.locator("#r-grab").input_value())
    pg.wait_for_timeout(2800); db = pg.evaluate("window.__db")
    cc = [c for c in db["cash_counts"] if c["count_date"] == "2026-12-19"]
    check("บันทึก grab_email 5200 · grab_after 640", cc and cc[0].get("grab_email") == 5200 and cc[0].get("grab_after") == 640, cc)
    check("daily_sales grab 5840", grab_sale(db, "2026-12-19") == 5840, grab_sale(db, "2026-12-19"))
    ra = [e for e in db["journal_entries"] if e.get("description") == "บันทึกรายได้ประจำวัน"]
    gl = [(l["account_code"], l["debit"], l["credit"]) for l in db["journal_lines"] if ra and l.get("entry_id") == ra[0]["id"] and l["account_code"] in ("1030-LS", "4030-LS")]
    check("ลงบัญชี Dr 1030 / Cr 4030 5840", sorted(gl) == [("1030-LS", 5840, 0), ("4030-LS", 0, 5840)], gl)
    check("ไม่มีเตือนเมื่อกรอกครบ", "⚠" not in pg.locator("#grab-split").inner_text(), pg.locator("#grab-split").inner_text())
    check("ไม่มี error (1)", not errs, errs); b.close()

    # 2) วันที่ 20: หักหลังเที่ยงคืนของรอบ 19 · ล็อกวันแล้วยังกรอกได้
    b, pg, errs = open_page(p, seed([{"id": "c1", "entity": "LS", "count_date": "2026-12-19", "grab_after": 640, "grab_email": 5200, "counted_cash": 0, "is_locked": True},
                                     {"id": "c2", "entity": "LS", "count_date": "2026-12-20", "counted_cash": 100, "is_locked": True}]), {},
                            "/test-harness/laab.html?d=2026-12-20", "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#grab-split", timeout=15000); pg.wait_for_timeout(500)
    check("ล็อกแล้ว ช่องอีเมลยังกรอกได้", pg.locator("#g-email").is_enabled())
    fill(pg, "#g-email", "6000"); fill(pg, "#g-after", "0")
    check("6000 − 640 + 0 = 5,360", pg.locator("#r-grab").input_value() == "5,360", pg.locator("#r-grab").input_value())
    pg.wait_for_timeout(2800); db = pg.evaluate("window.__db")
    check("daily_sales grab 5360 (วันล็อก)", grab_sale(db, "2026-12-20") == 5360, grab_sale(db, "2026-12-20"))
    ra = [e for e in db["journal_entries"] if e.get("description") == "บันทึกรายได้ประจำวัน" and e.get("entry_date") == "2026-12-20"]
    gl = [(l["account_code"], l["debit"], l["credit"]) for l in db["journal_lines"] if ra and l.get("entry_id") == ra[0]["id"] and l["account_code"] == "4030-LS"]
    check("วันล็อกลงบัญชีรายได้ Grab 5360", gl == [("4030-LS", 0, 5360)], gl)
    check("ไม่มี error (2)", not errs, errs); b.close()

    # 3) เมื่อวานยังไม่จดหลังเที่ยงคืน → เตือน คิดเป็น 0
    b, pg, errs = open_page(p, seed([{"id": "c1", "entity": "LS", "count_date": "2026-12-20", "grab_email": 100}]), {},
                            "/test-harness/laab.html?d=2026-12-21", "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#grab-split", timeout=15000); pg.wait_for_timeout(500)
    t = pg.locator("#grab-split").inner_text()
    check("เตือนรอบเมื่อวานยังไม่กรอกหลังเที่ยงคืน", "ยังไม่ได้กรอก Grab หลังเที่ยงคืน — ตอนนี้คิดเป็น 0" in t, t)
    check("ไม่มี error (3)", not errs, errs); b.close()

    # 4) วันก่อน 19 ธ.ค. เหมือนเดิม (ไม่มีกล่อง · ช่องพิมพ์เองได้)
    b, pg, errs = open_page(p, seed([]), {}, "/test-harness/laab.html?d=2026-12-18", "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#r-grab", timeout=15000); pg.wait_for_timeout(500)
    check("18 ธ.ค. ไม่มีกล่อง · ช่องเงินแกร๊ปพิมพ์ได้", pg.locator("#grab-split").count() == 0 and pg.locator("#r-grab").get_attribute("readonly") is None)
    check("ไม่มี error (4)", not errs, errs); b.close()

    # 5) (20 ธ.ค. 19:38) วันก่อนเริ่มใช้มี grab_after เก็บไว้ → หักตัวนั้น (18 ธ.ค. 2,680.75)
    b, pg, errs = open_page(p, seed([{"id": "c1", "entity": "LS", "count_date": "2026-12-18", "grab_after": 2680.75},
                                     {"id": "c2", "entity": "LS", "count_date": "2026-12-19", "grab_email": 10691.85, "grab_after": 2879.01}]), {},
                            "/test-harness/laab.html?d=2026-12-19", "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#grab-split", timeout=15000); pg.wait_for_timeout(800)
    t = pg.locator("#grab-split").inner_text()
    check("หักหลังเที่ยงคืน 18 ธ.ค. 2,680.75 · ไม่ขึ้นก่อนเริ่มใช้", "2,680.75" in t and "ก่อนเริ่มใช้" not in t, t)
    check("ช่องเงินแกร๊ป = 10,890.11", pg.locator("#r-grab").input_value() == "10,890.11", pg.locator("#r-grab").input_value())
    pg.wait_for_timeout(2800); db = pg.evaluate("window.__db")
    check("daily_sales grab 10890.11", grab_sale(db, "2026-12-19") == 10890.11, grab_sale(db, "2026-12-19"))
    check("ไม่มี error (5)", not errs, errs); b.close()
print("ผ่านทั้งหมด" if not fails else f"ไม่ผ่าน {len(fails)} ข้อ"); exit(1 if fails else 0)
