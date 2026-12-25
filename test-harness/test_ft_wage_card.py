# ทดสอบ: การ์ดค่าแรง FT แบบใหม่ (13 ธ.ค. 2569) — ค่าแรง + พิเศษ − หัก · จ่ายขึ้นเอง · ยอดคงเหลือเดียว (ฝาก − ค้างเบิก) · หักลบอัตโนมัติ
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def emp(i, n, r=500): return {"id": i, "entity": "FT", "name": n, "rate": r, "is_active": True}
def att(i, e, d, amt, de, ded=0): return {"id": i, "entity": "FT", "work_date": d, "employee_id": e, "amount": amt, "deferred": de, "advance_deducted": ded}
seed = {"employees": [emp("e1", "ก"), emp("e2", "ข"), emp("e3", "ค"), emp("e4", "ง"), emp("e5", "จ")],
  # ก ฝาก 300 · ข ค้างเบิก 1,000 · ค ฝาก 2,000 + ค้างเบิก 1,500 (สุทธิ ฝาก 500) · จ ฝาก 400
  "staff_attendance": [att("a1", "e1", "2026-12-03", 300, True), att("a3", "e3", "2026-12-03", 2000, True), att("a5", "e5", "2026-12-03", 400, True)],
  "staff_wage_payments": [],
  "staff_advances": [{"id": "v2", "entity": "FT", "advance_date": "2026-12-05", "employee_id": "e2", "amount": 1000, "payment_method": "cash"},
                     {"id": "v3", "entity": "FT", "advance_date": "2026-12-05", "employee_id": "e3", "amount": 1500, "payment_method": "cash"}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def db(pg, t): return [r for r in pg.evaluate("window.__db")[t] if r.get("work_date", r.get("pay_date", r.get("advance_date"))) == D]
def row(pg, n): return pg.locator(".wage-row", has=pg.locator(".wage-name", has_text=re.compile("^" + n + "$"))).first
def inp(pg, n, lab): return row(pg, n).locator(f"input[aria-label='{lab}']")
def bal(pg, n): return row(pg, n).locator(".wage-bal").inner_text().strip()
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(500)
    check("ไม่ติ๊ก → มีแค่ช่องรับเงิน", [x.get_attribute("aria-label") for x in row(pg, "จ").locator("input:not([type=checkbox])").all()] == ["รับเงิน"])
    check("ไม่ติ๊ก → ขึ้น 'ไม่มา'", "ไม่มา" in row(pg, "จ").inner_text())
    check("จ ยอดคงเหลือ ฝาก 400", bal(pg, "จ") == "รวมฝาก 400", bal(pg, "จ"))
    check("ค ฝาก 2,000 ค้างเบิก 1,500 → แสดงสุทธิ ฝาก 500", bal(pg, "ค") == "รวมฝาก 500", bal(pg, "ค"))
    check("ข ค้างเบิก 1,000 (สีแดง)", bal(pg, "ข") == "ค้างเบิก 1,000", bal(pg, "ข"))
    for n in "กขคง": row(pg, n).locator("input[type=checkbox]").check()
    check("ติ๊กมา → ขึ้น (500/วัน)", row(pg, "ก").locator(".wage-rate").inner_text() == "(500/วัน)")
    check("ติ๊กมา → จ่ายขึ้น 500 เอง", inp(pg, "ก", "จ่าย").input_value() == "500")
    check("ยังไม่มีพิเศษ/หัก → ไม่มีช่องหมายเหตุ", inp(pg, "ก", "หมายเหตุ").count() == 0)
    # ก: พิเศษ 100 → จ่าย 600 · หมายเหตุขึ้น · แล้วจ่ายจริง 1,000 (เกิน 400: หักฝาก 300 + ค้างเบิก 100)
    inp(pg, "ก", "ค่าแรงพิเศษ").fill("100")
    check("ใส่พิเศษ 100 → จ่ายขึ้น 600", inp(pg, "ก", "จ่าย").input_value() == "600", inp(pg, "ก", "จ่าย").input_value())
    check("ใส่พิเศษ → ช่องหมายเหตุขึ้น", inp(pg, "ก", "หมายเหตุ").count() == 1)
    inp(pg, "ก", "หมายเหตุ").fill("OT 2 ชม.")
    check("ก จ่าย 600 → คงเหลือเดิม ฝาก 300", bal(pg, "ก") == "รวมฝาก 300", bal(pg, "ก"))
    inp(pg, "ก", "จ่าย").fill("1000")
    check("ก จ่าย 1,000 → ค้างเบิก 100", bal(pg, "ก") == "ค้างเบิก 100", bal(pg, "ก"))
    # ข: หัก 100 → จ่าย 400 · จ่ายจริง 0 → หักค้างเบิก 400 → ค้างเบิก 600
    inp(pg, "ข", "หัก").fill("100")
    check("หัก 100 → จ่ายขึ้น 400", inp(pg, "ข", "จ่าย").input_value() == "400")
    inp(pg, "ข", "จ่าย").fill("0")
    check("ข จ่าย 0 → ค้างเบิก 600", bal(pg, "ข") == "ค้างเบิก 600", bal(pg, "ข"))
    # ค: จ่ายครบ 500 → สุทธิยังฝาก 500 (หักลบ 1,500 ในบัญชี)
    check("ค จ่ายครบ → ฝาก 500", bal(pg, "ค") == "รวมฝาก 500", bal(pg, "ค"))
    # ง: จ่าย 200 → ฝาก 300
    inp(pg, "ง", "จ่าย").fill("200")
    check("ง จ่าย 200 → ฝาก 300", bal(pg, "ง") == "รวมฝาก 300", bal(pg, "ง"))
    foot = pg.locator(".wage-cards > p").inner_text()
    check("รวมค่าแรง 2,000 · จ่ายสด 1,700", "2,000" in foot and "1,700" in foot, foot)
    pg.locator("button.save").click(); pg.wait_for_timeout(900)
    A = {a["employee_id"]: a for a in db(pg, "staff_attendance")}
    P = db(pg, "staff_wage_payments"); V = db(pg, "staff_advances")
    def s(rows, e, off=False): return sum(r["amount"] for r in rows if r["employee_id"] == e and bool(r.get("is_offset")) == off)
    check("ก: amount 600 extra 100 note OT · จ่ายฝาก 300 · เบิก 100", (A["e1"]["amount"], A["e1"]["extra_amount"], A["e1"]["note"], A["e1"]["deferred"], s(P, "e1"), s(V, "e1")) == (600, 100, "OT 2 ชม.", False, 300, 100), (A.get("e1"), s(P, "e1"), s(V, "e1")))
    check("ข: amount 400 deduct 100 · หักเบิก 400", (A["e2"]["amount"], A["e2"]["deduct_amount"], A["e2"]["deferred"], A["e2"]["advance_deducted"]) == (400, 100, False, 400), A.get("e2"))
    check("ค: จ่ายครบ + คู่หักลบ 1,500 (is_offset)", (A["e3"]["deferred"], s(P, "e3"), s(P, "e3", True), s(V, "e3", True)) == (False, 0, 1500, -1500), (A.get("e3"), P, V))
    check("ง: ฝากทั้งวัน + จ่าย 200", (A["e4"]["deferred"], s(P, "e4")) == (True, 200), (A.get("e4"), s(P, "e4")))
    check("จ ไม่ได้ติ๊ก → ไม่มีรายการ", "e5" not in A)
    check("หลังบันทึก ยอดคงเหลือตรง", [bal(pg, n) for n in "กขคงจ"] == ["ค้างเบิก 100", "ค้างเบิก 600", "รวมฝาก 500", "รวมฝาก 300", "รวมฝาก 400"], [bal(pg, n) for n in "กขคงจ"])
    check("โหลดใหม่ ก: พิเศษ 100 · จ่าย 1000 · หมายเหตุ", (inp(pg, "ก", "ค่าแรงพิเศษ").input_value(), inp(pg, "ก", "จ่าย").input_value(), inp(pg, "ก", "หมายเหตุ").input_value()) == ("100", "1000", "OT 2 ชม."))
    check("โหลดใหม่ ข: หัก 100 · จ่าย 0 · ค่าแรง 500", (inp(pg, "ข", "หัก").input_value(), inp(pg, "ข", "จ่าย").input_value(), row(pg, "ข").locator(".wage-rate").inner_text()) == ("100", "0", "(500/วัน)"))
    check("คู่หักลบไม่ขึ้นในรายการ 'จ่ายแล้ววันนี้/เบิกล่วงหน้าวันนี้'", "จ่ายแล้ววันนี้" not in pg.inner_text("body") and "เบิกล่วงหน้าวันนี้" not in pg.inner_text("body"))
    # แก้ทุกคน (แตะ) แล้วบันทึกซ้ำ → ไม่ซ้ำซ้อน
    # 25 ธ.ค. 2569: ค่าเหมือนเดิม = ปุ่มเขียวกดไม่ได้ → แตะทุกคน (เปลี่ยนแล้วใส่กลับ) + แก้หมายเหตุ ก ให้บันทึกซ้ำได้
    for n in "กขคง": o = inp(pg, n, "จ่าย").input_value(); inp(pg, n, "จ่าย").fill("1"); inp(pg, n, "จ่าย").fill(o)
    inp(pg, "ก", "หมายเหตุ").fill("แก้หมายเหตุ")
    pg.locator("button.save").click(); pg.wait_for_timeout(900)
    P2 = db(pg, "staff_wage_payments"); V2 = db(pg, "staff_advances")
    check("บันทึกซ้ำ ไม่ซ้ำซ้อน", (len(P2), len(V2)) == (len(P), len(V)), (P2, V2))
    check("บันทึกซ้ำ ยอดคงเหลือเดิม", [bal(pg, n) for n in "กขคงจ"] == ["ค้างเบิก 100", "ค้างเบิก 600", "รวมฝาก 500", "รวมฝาก 300", "รวมฝาก 400"], [bal(pg, n) for n in "กขคงจ"])
    # หักเกินค่าแรง → ไม่บันทึก
    inp(pg, "ง", "หัก").fill("600")
    check("หักเกินค่าแรง → ขึ้นเตือน", "หักเกินค่าแรง" in row(pg, "ง").inner_text())
    n0 = len(pg.evaluate("window.__log")); pg.locator("button.save").click(); pg.wait_for_timeout(500)
    check("หักเกิน → ไม่บันทึก", len(pg.evaluate("window.__log")) == n0)
    # เอาติ๊กออก → ช่องหาย ข้อมูลถูกลบเมื่อบันทึก
    inp(pg, "ง", "หัก").fill(""); row(pg, "ง").locator("input[type=checkbox]").uncheck()
    check("เอาติ๊กออก → เหลือแค่ช่องรับเงิน (ว่าง)", [x.get_attribute("aria-label") for x in row(pg, "ง").locator("input:not([type=checkbox])").all()] == ["รับเงิน"] and inp(pg, "ง", "รับเงิน").input_value() == "")
    pg.locator("button.save").click(); pg.wait_for_timeout(900)
    check("เอาติ๊กออก + บันทึก → ง ไม่มีรายการวันนี้", not [r for r in db(pg, "staff_attendance") + db(pg, "staff_wage_payments") if r["employee_id"] == "e4"])
    check("ไม่มี error ในหน้า", not errs, errs[:3]); pg.set_viewport_size({"width": 820, "height": 1100}); pg.screenshot(path="/tmp/th/wage_card.png", full_page=True); b.close()
# จัดวางตามขนาดจอ: จอกว้าง = บรรทัดเดียว · มือถือ = 2 บรรทัด
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(400)
    row(pg, "ก").locator("input[type=checkbox]").check()
    def ys(): return sorted({round(inp(pg, "ก", l).bounding_box()["y"]) for l in ["ค่าแรงพิเศษ", "หัก", "จ่าย"]})
    pg.set_viewport_size({"width": 820, "height": 1000}); pg.wait_for_timeout(200)
    check("iPad 820px: พิเศษ/หัก/จ่าย อยู่บรรทัดเดียว", len(ys()) == 1, ys()); pg.screenshot(path="/tmp/th/wage_wide.png")
    pg.set_viewport_size({"width": 375, "height": 800}); pg.wait_for_timeout(200)
    check("มือถือ 375px: แบ่ง 2 บรรทัด", len(ys()) == 2, ys()); pg.screenshot(path="/tmp/th/wage_phone.png")
    w = inp(pg, "ก", "จ่าย").bounding_box()["width"]; check("มือถือ: ช่องจ่ายกว้างพอ (≥70px)", w >= 70, w)
    check("ไม่มี error ในหน้า (รอบ 2)", not errs, errs[:3]); b.close()
# 14 ธ.ค. 2569: ปุ่มฝาก · ไม่มาแต่รับเงิน · ปุ่มเลื่อนวันที่ · ไม่มีส่วนจ่ายที่ฝาก/เบิกเงินแล้ว
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(400)
    body = pg.inner_text("body")
    check("เอาส่วน จ่ายที่ฝาก/เบิกเงิน ออกแล้ว", "จ่ายที่ฝาก" not in body and "เบิกเงิน" not in body and "ค่าแรงที่ฝากไว้" not in body)
    check("ไม่ติ๊ก → ไม่มีปุ่มฝาก", row(pg, "จ").locator(".wage-dep").count() == 0)
    row(pg, "ก").locator("input[type=checkbox]").check()
    row(pg, "ก").locator(".wage-dep").click()
    check("กดฝาก → จ่าย 0 · ฝาก 800", (inp(pg, "ก", "จ่าย").input_value(), bal(pg, "ก")) == ("0", "รวมฝาก 800"), (inp(pg, "ก", "จ่าย").input_value(), bal(pg, "ก")))
    check("กดฝาก → ปุ่มเป็นสถานะกด", row(pg, "ก").locator(".wage-dep").get_attribute("aria-pressed") == "true")
    row(pg, "ก").locator(".wage-dep").click()
    check("กดฝากซ้ำ → จ่ายกลับ 500", inp(pg, "ก", "จ่าย").input_value() == "500")
    row(pg, "ก").locator(".wage-dep").click()
    # จ ฝาก 400 ไม่มา รับ 1,000 → หักฝาก 400 + ค้างเบิก 600 · ค (ฝาก 2,000 ค้างเบิก 1,500) รับ 300 → ฝาก 200
    inp(pg, "จ", "รับเงิน").fill("1000")
    check("จ รับเงิน 1,000 → ค้างเบิก 600", bal(pg, "จ") == "ค้างเบิก 600", bal(pg, "จ"))
    inp(pg, "ค", "รับเงิน").fill("300")
    check("ค รับเงิน 300 → ฝาก 200", bal(pg, "ค") == "รวมฝาก 200", bal(pg, "ค"))
    foot = pg.locator(".wage-cards > p").inner_text()
    check("รวมค่าแรง 500 · จ่ายสด 1,300", "500" in foot and "1,300" in foot, foot)
    pg.locator("button.save").click(); pg.wait_for_timeout(900)
    A = {a["employee_id"]: a for a in db(pg, "staff_attendance")}
    P = db(pg, "staff_wage_payments"); V = db(pg, "staff_advances")
    def s(rows, e, off=False): return sum(r["amount"] for r in rows if r["employee_id"] == e and bool(r.get("is_offset")) == off)
    check("ก กดฝาก → ฝากทั้งวัน", (A["e1"]["deferred"], A["e1"]["amount"], s(P, "e1")) == (True, 500, 0), A.get("e1"))
    check("จ: ไม่มีเช็คชื่อ · จ่ายที่ฝาก 400 · เบิก 600", ("e5" not in A, s(P, "e5"), s(V, "e5")) == (True, 400, 600), (P, V))
    check("จ: หมายเหตุ เช็คชื่อ (รับเงินวันไม่มา)", any(r["employee_id"] == "e5" and "รับเงินวันไม่มา" in (r.get("note") or "") for r in V))
    check("ค: จ่ายที่ฝาก 300 + คู่หักลบ 1,500", ("e3" not in A, s(P, "e3"), s(P, "e3", True), s(V, "e3", True)) == (True, 300, 1500, -1500), (P, V))
    check("หลังบันทึก ยอดตรง", [bal(pg, n) for n in "กคจ"] == ["รวมฝาก 800", "รวมฝาก 200", "ค้างเบิก 600"], [bal(pg, n) for n in "กคจ"])
    check("โหลดใหม่ จ รับเงินขึ้น 1000 · ค 300", (inp(pg, "จ", "รับเงิน").input_value(), inp(pg, "ค", "รับเงิน").input_value()) == ("1000", "300"))
    # แก้จ รับเงินเป็นว่าง → ลบรายการ
    inp(pg, "จ", "รับเงิน").fill(""); pg.locator("button.save").click(); pg.wait_for_timeout(900)
    check("ลบยอดรับเงิน จ → ไม่มีรายการ · ฝาก 400", (not [r for r in db(pg, "staff_wage_payments") + db(pg, "staff_advances") if r["employee_id"] == "e5"], bal(pg, "จ")) == (True, "รวมฝาก 400"), bal(pg, "จ"))
    d0 = pg.locator("input[aria-label='วันที่']").input_value()
    pg.locator("button[aria-label='วันถัดไป']").click(); pg.wait_for_timeout(400)
    d1 = pg.locator("input[aria-label='วันที่']").input_value()
    pg.locator("button[aria-label='วันก่อน']").click(); pg.locator("button[aria-label='วันก่อน']").click(); pg.wait_for_timeout(400)
    d2 = pg.locator("input[aria-label='วันที่']").input_value()
    check("ปุ่ม ▶ ◀ เลื่อนวันที่", (d0, d1, d2) == (D, "2026-12-13", "2026-12-11"), (d0, d1, d2))
    pg.locator("button[aria-label='วันถัดไป']").click(); pg.wait_for_timeout(400)
    pg.set_viewport_size({"width": 820, "height": 1100}); pg.screenshot(path="/tmp/th/wage_v3_ipad.png", full_page=True)
    pg.set_viewport_size({"width": 375, "height": 900}); pg.screenshot(path="/tmp/th/wage_v3_phone.png", full_page=True)
    check("ไม่มี error ในหน้า (รอบ 3)", not errs, errs[:3]); b.close()
print("\nสรุปรอบจัดวาง:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
