# ทดสอบ: การ์ดค่าแรงโรงลูกชิ้น (FT) — ปุ่ม "เบิกเพิ่ม" + คอลัมน์ "ค้างเบิก"
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
seed = {"employees": [{"id": "e1", "entity": "FT", "name": "ติ", "rate": 500, "is_active": True}, {"id": "e2", "entity": "FT", "name": "น้อย", "rate": 700, "is_active": True}],
  "staff_attendance": [{"id": "a1", "entity": "FT", "work_date": "2026-12-08", "employee_id": "e2", "amount": 700, "deferred": False, "advance_deducted": 200}],
  "staff_wage_payments": [], "staff_advances": [{"id": "v1", "entity": "FT", "advance_date": "2026-12-05", "employee_id": "e2", "amount": 1000, "payment_method": "cash"}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def advs(pg): return [l for l in pg.evaluate("window.__log") if l["table"] == "staff_advances"]
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(500)
    check("มีหัวคอลัมน์ ค้างเบิก", pg.locator("th", has_text="ค้างเบิก").count() == 1)
    rows = pg.locator("table").first.locator("tbody tr"); check("2 แถวพนักงาน", rows.count() == 2, rows.count())
    check("ปุ่มเบิกเพิ่มทุกแถว (ไม่ต้องติ๊กมา)", pg.locator("button", has_text="เบิกเพิ่ม").count() == 2)
    r2 = rows.nth(1).inner_text(); check("น้อย ค้างเบิก 800 (1,000 − หัก 200)", "800" in r2, r2)
    check("ติ ไม่มียอดค้างเบิก", all(ch not in rows.nth(0).inner_text() for ch in ["300", "800"]))
    # กดเบิกเพิ่มของ ติ
    pg.locator("button", has_text="เบิกเพิ่ม").first.click(); pg.wait_for_timeout(200)
    check("กดแล้วมีช่องใส่จำนวน", pg.locator("button", has_text="ยืนยันเบิก").count() == 1)
    pg.locator("button", has_text="ยืนยันเบิก").click(); pg.wait_for_timeout(300)
    check("ไม่ใส่จำนวน → ไม่บันทึก", len(advs(pg)) == 0, advs(pg))
    pg.locator("tr", has_text="ติ เบิกเพิ่ม").locator("input").fill("300")
    pg.locator("button", has_text="ยืนยันเบิก").click(); pg.wait_for_timeout(700)
    a = advs(pg); check("บันทึก staff_advances 1 แถว", len(a) == 1 and a[0]["op"] == "insert", a)
    if a:
        r = a[0]["rows"][0]
        check("ข้อมูลถูก (FT · e1 · 300 · วันที่เลือก · เงินสด)", (r["entity"], r["employee_id"], r["amount"], r["advance_date"], r["payment_method"]) == ("FT", "e1", 300, D, "cash"), r)
    check("ช่องใส่จำนวนปิดหลังบันทึก", pg.locator("button", has_text="ยืนยันเบิก").count() == 0)
    r1 = pg.locator("table").first.locator("tbody tr").nth(0).inner_text(); check("ติ ค้างเบิก 300 ขึ้นในแถว", "300" in r1, r1)
    body = pg.inner_text("body"); check("บรรทัด 'ติดเงินโรงงาน' นับยอดใหม่ (ติ 300)", "ติดเงินโรงงาน" in body and "ติ 300" in body, body[-400:])
    # ยกเลิก
    pg.locator("button", has_text="เบิกเพิ่ม").nth(1).click(); pg.locator("button", has_text="ยกเลิก").click(); pg.wait_for_timeout(200)
    check("ยกเลิกแล้วไม่บันทึกเพิ่ม", len(advs(pg)) == 1)
    check("ไม่มี error ในหน้า", not errs, errs[:3]); pg.screenshot(path="/tmp/th/wage.png", full_page=True); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
