# ทดสอบ: การ์ดค่าแรง FT — ติ๊กมาแล้วยังไม่เลือก · จ่ายแล้ว → กรอกยอดที่จ่าย → แยกเป็น ฝาก/เบิก/หักเบิก
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def emp(i, n, r): return {"id": i, "entity": "FT", "name": n, "rate": r, "is_active": True}
seed = {"employees": [emp("e1", "ก", 500), emp("e2", "ข", 500), emp("e3", "ค", 500), emp("e4", "ง", 500), emp("e5", "จ", 500), emp("e6", "ฉ", 500)],
  # ค: ยอดฝากเดิม 300 · ง: ค้างเบิก 1,000 · จ: ค้างเบิก 200
  "staff_attendance": [{"id": "a0", "entity": "FT", "work_date": "2026-12-03", "employee_id": "e3", "amount": 300, "deferred": True, "advance_deducted": 0}],
  "staff_wage_payments": [],
  "staff_advances": [{"id": "v1", "entity": "FT", "advance_date": "2026-12-05", "employee_id": "e4", "amount": 1000, "payment_method": "cash"},
                     {"id": "v2", "entity": "FT", "advance_date": "2026-12-05", "employee_id": "e5", "amount": 200, "payment_method": "cash"}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def db(pg, t): return [r for r in pg.evaluate("window.__db")[t] if r.get("work_date", r.get("pay_date", r.get("advance_date"))) == D]
import re
def row(pg, name): return pg.locator("table").first.locator("tbody tr", has=pg.locator("td:first-child .wage-name", has_text=re.compile("^" + name + "$"))).first
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(400)
    names = ["ก", "ข", "ค", "ง", "จ", "ฉ"]
    for n in names: row(pg, n).locator("input[type=checkbox]").check()
    r = row(pg, "ก"); bold = r.locator("button", has_text="จ่ายแล้ว").evaluate("b => getComputedStyle(b).fontWeight")
    check("ติ๊กมาแล้ว ปุ่มจ่ายแล้วยังไม่ถูกเลือก", bold in ("400", "normal"), bold)
    pg.locator("button.save").click(); pg.wait_for_timeout(400)
    check("ไม่เลือกจ่าย/ฝาก → ไม่บันทึก", not db(pg, "staff_attendance"), db(pg, "staff_attendance"))
    def pay(n, v):
        row(pg, n).locator("button", has_text="จ่ายแล้ว").click(); inp = pg.locator("tr.wage-pay", has_text=re.compile("^" + n + " จ่ายวันนี้")).locator("input")
        inp.fill(v); return pg.locator("tr.wage-pay", has_text=re.compile("^" + n + " จ่ายวันนี้")).inner_text()
    row(pg, "ก").locator("button", has_text="จ่ายแล้ว").click()
    check("กดจ่ายแล้ว → ช่องกรอก ใส่ค่าแรงไว้ให้ 500", pg.locator("tr.wage-pay", has_text=re.compile("^ก จ่ายวันนี้")).locator("input").input_value() == "500")
    t = {"ข": pay("ข", "300"), "ค": pay("ค", "1000"), "ง": pay("ง", "0"), "จ": pay("จ", "-")}
    row(pg, "ฉ").locator("button", has_text="ฝากไว้").click()
    check("ข้อความ ข: เข้ายอดฝาก 200", "เข้ายอดฝาก 200" in t["ข"], t["ข"])
    check("ข้อความ ค: หักยอดฝาก 300 · ค้างเบิก 200", "หักยอดฝาก 300" in t["ค"] and "ค้างเบิก 200" in t["ค"], t["ค"])
    check("ข้อความ ง: หักค้างเบิก 500", "หักค้างเบิก 500" in t["ง"], t["ง"])
    check("ข้อความ จ: หักค้างเบิก 200 · เข้ายอดฝาก 300", "หักค้างเบิก 200" in t["จ"] and "เข้ายอดฝาก 300" in t["จ"], t["จ"])
    pg.locator("button.save").click(); pg.wait_for_timeout(800)
    att = {a["employee_id"]: a for a in db(pg, "staff_attendance")}
    pays = {}; [pays.__setitem__(x["employee_id"], pays.get(x["employee_id"], 0) + x["amount"]) for x in db(pg, "staff_wage_payments")]
    advs = {}; [advs.__setitem__(x["employee_id"], advs.get(x["employee_id"], 0) + x["amount"]) for x in db(pg, "staff_advances")]
    check("บันทึก 6 คน", len(att) == 6, att.keys())
    check("ก จ่ายครบ: ไม่ฝาก ไม่หัก ไม่มีเงินเพิ่ม", (att["e1"]["deferred"], att["e1"]["advance_deducted"], pays.get("e1"), advs.get("e1")) == (False, 0, None, None), (att["e1"], pays.get("e1")))
    check("ข จ่าย 300: ฝากทั้งวัน + จ่ายที่ฝาก 300 (สุทธิฝาก 200)", (att["e2"]["deferred"], pays.get("e2")) == (True, 300), (att["e2"], pays.get("e2")))
    check("ค จ่าย 1,000: จ่ายที่ฝาก 300 + เบิก 200", (att["e3"]["deferred"], pays.get("e3"), advs.get("e3")) == (False, 300, 200), (att["e3"], pays.get("e3"), advs.get("e3")))
    check("ง จ่าย 0: หักเบิก 500", (att["e4"]["deferred"], att["e4"]["advance_deducted"]) == (False, 500), att["e4"])
    check("จ จ่าย -: หักเบิก 500 (สุทธิ ค้างเบิก 0 ฝาก 300)", (att["e5"]["deferred"], att["e5"]["advance_deducted"]) == (False, 500), att["e5"])
    check("ฉ ฝากไว้: ฝากทั้งวัน ไม่มีเงิน", (att["e6"]["deferred"], pays.get("e6")) == (True, None), att["e6"])
    def cols(n): c = row(pg, n).locator("td"); return (c.nth(4).inner_text().strip(), c.nth(5).inner_text().strip())
    check("คอลัมน์ ข: ฝาก 200", cols("ข") == ("200", ""), cols("ข"))
    check("คอลัมน์ ค: ฝากว่าง · ค้างเบิก 200", cols("ค") == ("", "200"), cols("ค"))
    check("คอลัมน์ ง: ค้างเบิก 500", cols("ง") == ("", "500"), cols("ง"))
    check("คอลัมน์ จ: ฝาก 300 · ค้างเบิกว่าง", cols("จ") == ("300", ""), cols("จ"))
    check("คอลัมน์ ฉ: ฝาก 500", cols("ฉ") == ("500", ""), cols("ฉ"))
    check("โหลดใหม่ ปุ่มยังเลือกตามที่บันทึก (ข = จ่าย 300)", pg.locator("tr.wage-pay", has_text=re.compile("^ข จ่ายวันนี้")).locator("input").input_value() == "300")
    check("โหลดใหม่ ค ยังเป็นจ่าย 1000", pg.locator("tr.wage-pay", has_text=re.compile("^ค จ่ายวันนี้")).locator("input").input_value() == "1000", pg.locator("tr.wage-pay", has_text=re.compile("^ค จ่ายวันนี้")).locator("input").input_value())
    check("รายการที่เช็คชื่อสร้าง ไม่ขึ้นในรายการ 'จ่ายแล้ววันนี้/เบิกล่วงหน้าวันนี้'", "จ่ายแล้ววันนี้" not in pg.inner_text("body") and "เบิกล่วงหน้าวันนี้" not in pg.inner_text("body"))
    # บันทึกซ้ำ ไม่ซ้ำซ้อน · แก้ ข เป็น 500 → ไม่เหลือจ่ายที่ฝาก
    pay("ข", "500"); pg.locator("button.save").click(); pg.wait_for_timeout(800)
    pg.locator("button.save").click(); pg.wait_for_timeout(800)
    pays2 = [x for x in db(pg, "staff_wage_payments")]; advs2 = db(pg, "staff_advances")
    check("บันทึกซ้ำ: ข ไม่มีจ่ายที่ฝากค้าง · ค ยังมี 300 ครั้งเดียว", sorted((x["employee_id"], x["amount"]) for x in pays2) == [("e3", 300)], pays2)
    check("บันทึกซ้ำ: เบิกของ ค มี 200 ครั้งเดียว", [(x["employee_id"], x["amount"]) for x in advs2] == [("e3", 200)], advs2)
    check("ไม่มี error ในหน้า", not errs, errs[:3]); pg.screenshot(path="/tmp/th/wage_pay.png", full_page=True); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
