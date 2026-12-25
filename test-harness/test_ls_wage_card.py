# ทดสอบ: การ์ดค่าแรงร้านลาบ/ร้านก๋วยเตี๋ยว (14 ธ.ค. 2569) — แบบเดียวกับโรงลูกชิ้น/ซัน-เกด · เงินออกลิ้นชัก · ใบบัญชีรายวัน (B/K/L/M/F/Z)
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def emp(i, n, r=400, ent="LS"): return {"id": i, "entity": ent, "name": n, "pay_type": "daily", "rate": r, "is_active": True}
def att(i, e, d, amt, de, ent="LS"): return {"id": i, "entity": ent, "work_date": d, "employee_id": e, "amount": amt, "deferred": de, "advance_deducted": 0}
# ก ฝาก 300 · ข ค้างเบิก 1,000 · ค ฝาก 2,000 + ค้างเบิก 1,500 · จ ฝาก 400 · นัท (NS) ไม่ขึ้นหน้าร้านลาบ
seed = {"employees": [emp("e1", "ก"), emp("e2", "ข"), emp("e3", "ค"), emp("e5", "จ"), emp("n1", "นัท", 450, "NS")],
  "staff_attendance": [att("a1", "e1", "2026-12-03", 300, True), att("a3", "e3", "2026-12-03", 2000, True), att("a5", "e5", "2026-12-03", 400, True),
                       att("an", "n1", "2026-12-03", 450, True, "NS")],
  "staff_wage_payments": [],
  "staff_advances": [{"id": "v2", "entity": "LS", "advance_date": "2026-12-05", "employee_id": "e2", "amount": 1000, "payment_method": "cash"},
                     {"id": "v3", "entity": "LS", "advance_date": "2026-12-05", "employee_id": "e3", "amount": 1500, "payment_method": "cash"}],
  "payroll_months": [], "journal_entries": [], "journal_lines": [], "cash_counts": [], "daily_sales": [], "daily_purchases": [],
  "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def db(pg, t): return [r for r in pg.evaluate("window.__db")[t] if r.get("work_date", r.get("pay_date", r.get("advance_date"))) == D and r.get("entity") == "LS"]
def row(pg, n): return pg.locator(".wrow", has=pg.locator(".wname", has_text=re.compile("^" + n + "$"))).first
def inp(pg, n, lab): return row(pg, n).locator(f"input[aria-label='{lab}']")
def bal(pg, n): return row(pg, n).locator(".wbalbox").inner_text().strip()
def jr(pg):
    d = pg.evaluate("window.__db"); E = {e["id"]: e for e in d["journal_entries"] if e["entity"] == "LS" and e["entry_date"] == D}
    out = {}
    for l in d["journal_lines"]:
        e = E.get(l["entry_id"])
        if e: out.setdefault(e["voucher_no"].split("-")[-1], []).append((l["account_code"], l["debit"], l["credit"]))
    return out
def wait_post(pg):
    pg.wait_for_timeout(2500)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("text=ค่าแรงคนงาน", timeout=15000); pg.wait_for_timeout(500)
    body = pg.inner_text("body")
    check("เอาการ์ดพนักงานเดิมออก (ปิดยอดค่าแรงเดือน · เบิกล่วงหน้า · รายเดือน)", all(x not in body for x in ["ปิดยอดค่าแรงเดือนนี้", "เงินเบิกล่วงหน้าวันนี้", "ทะเบียนพนักงาน"]), [x for x in ["ปิดยอดค่าแรงเดือนนี้", "เงินเบิกล่วงหน้าวันนี้", "ทะเบียนพนักงาน"] if x in body])
    if not pg.locator(".wcard").count(): pg.locator("button.chead", has_text="ค่าแรงคนงาน").click()
    pg.wait_for_selector(".wcard")
    body = pg.inner_text(".wcard")
    check("ในการ์ดไม่มี จ่ายแล้ว/ฝากไว้/จ่ายที่ฝาก/รายเดือน", all(x not in body for x in ["จ่ายแล้ว", "ฝากไว้", "จ่ายที่ฝาก", "รายเดือน"]))
    check("หน้าร้านลาบ ไม่มีชื่อพนักงานร้านก๋วยเตี๋ยว", row(pg, "นัท").count() == 0)
    check("ไม่ติ๊ก → มีแค่ช่องรับเงิน", [x.get_attribute("aria-label") for x in row(pg, "จ").locator("input:not([type=checkbox])").all()] == ["รับเงิน"])
    check("ยอดเริ่ม ก ฝาก 300 · ข ค้างเบิก 1,000 · ค ฝาก 500 · จ ฝาก 400", [bal(pg, n) for n in "กขคจ"] == ["รวมฝาก 300", "ค้างเบิก 1,000", "รวมฝาก 500", "รวมฝาก 400"], [bal(pg, n) for n in "กขคจ"])
    for n in "กข": row(pg, n).locator("input[type=checkbox]").check()
    check("ติ๊กมา → จ่ายขึ้น 400", inp(pg, "ก", "จ่าย").input_value() == "400")
    inp(pg, "ก", "ค่าแรงพิเศษ").fill("100"); inp(pg, "ก", "หมายเหตุ").fill("OT")
    check("พิเศษ 100 → จ่าย 500", inp(pg, "ก", "จ่าย").input_value() == "500")
    inp(pg, "ก", "จ่าย").fill("1000")
    check("ก จ่าย 1,000 → ค้างเบิก 200", bal(pg, "ก") == "ค้างเบิก 200", bal(pg, "ก"))
    inp(pg, "ข", "หัก").fill("100"); row(pg, "ข").locator(".wdep").click()
    check("ข หัก 100 + กดฝาก → จ่าย 0 · ค้างเบิก 700", (inp(pg, "ข", "จ่าย").input_value(), bal(pg, "ข")) == ("0", "ค้างเบิก 700"), bal(pg, "ข"))
    inp(pg, "ค", "รับเงิน").fill("300"); inp(pg, "จ", "รับเงิน").fill("1000")
    check("ค รับ 300 → ฝาก 200 · จ รับ 1,000 → ค้างเบิก 600", (bal(pg, "ค"), bal(pg, "จ")) == ("รวมฝาก 200", "ค้างเบิก 600"), (bal(pg, "ค"), bal(pg, "จ")))
    foot = pg.locator(".wsum").inner_text()
    check("รวมค่าแรง 800 · จ่ายจากลิ้นชัก 2,300", "800" in foot and "2,300" in foot, foot)
    pg.locator(".wsave").click(); wait_post(pg)
    A = {a["employee_id"]: a for a in db(pg, "staff_attendance")}
    P = db(pg, "staff_wage_payments"); V = db(pg, "staff_advances")
    def s(rows, e, off=False): return sum(r["amount"] for r in rows if r["employee_id"] == e and bool(r.get("is_offset")) == off)
    check("ก: amount 500 extra 100 · จ่ายฝาก 300 · เบิก 200", (A["e1"]["amount"], A["e1"]["extra_amount"], A["e1"]["note"], s(P, "e1"), s(V, "e1")) == (500, 100, "OT", 300, 200), (A.get("e1"), P, V))
    check("ข: amount 300 deduct 100 · หักเบิก 300", (A["e2"]["amount"], A["e2"]["deduct_amount"], A["e2"]["deferred"], A["e2"]["advance_deducted"]) == (300, 100, False, 300), A.get("e2"))
    check("ค: จ่ายที่ฝาก 300 + คู่หักลบ 1,500", (s(P, "e3"), s(P, "e3", True), s(V, "e3", True)) == (300, 1500, -1500), (P, V))
    check("จ: จ่ายที่ฝาก 400 + เบิก 600", (s(P, "e5"), s(V, "e5")) == (400, 600), (P, V))
    J = jr(pg)
    def amt(v, code, side): return sum(x[1 if side == "dr" else 2] for x in J.get(v, []) if x[0] == code)
    check("ใบ B (จ่ายสด): ค่าแรง 6010 = 500", amt("B", "6010-LS", "dr") == 500, J)
    check("ใบ M: ค่าแรงหักคืนเบิก 300 (Dr 6010 / Cr 1032)", (amt("M", "6010-LS", "dr"), amt("M", "1032-LS", "cr")) == (300, 300), J.get("M"))
    check("ใบ L: จ่ายที่ฝาก 1,000 (ไม่นับคู่หักลบ)", (amt("L", "2020-LS", "dr"), amt("L", "1010-LS", "cr")) == (1000, 1000), J.get("L"))
    check("ใบ F: เบิก 800 (ไม่นับคู่หักลบ)", (amt("F", "1032-LS", "dr"), amt("F", "1010-LS", "cr")) == (800, 800), J.get("F"))
    check("ใบ Z: หักลบ Dr 2020 / Cr 1032 1,500", (amt("Z", "2020-LS", "dr"), amt("Z", "1032-LS", "cr")) == (1500, 1500), J.get("Z"))
    check("ไม่มีใบ K (ไม่มีใครฝากวันนี้)", "K" not in J, J.get("K"))
    check("ทุกใบสมดุล", J and all(abs(sum(x[1] for x in L) - sum(x[2] for x in L)) < 0.01 for L in J.values()), J)
    check("หลังบันทึก ยอดตรง", [bal(pg, n) for n in "กขคจ"] == ["ค้างเบิก 200", "ค้างเบิก 700", "รวมฝาก 200", "ค้างเบิก 600"], [bal(pg, n) for n in "กขคจ"])
    check("ค่ากลับมาครบหลังบันทึก", (inp(pg, "ก", "จ่าย").input_value(), inp(pg, "ข", "จ่าย").input_value(), inp(pg, "จ", "รับเงิน").input_value()) == ("1000", "0", "1000"))
    # เปลี่ยนวันไปแล้วกลับมา (โหลดข้อมูลวันใหม่จากฐานข้อมูล — ฐานข้อมูลปลอมรีเซ็ตเมื่อรีเฟรชหน้า)
    pg.get_by_label("วันถัดไป").click(); pg.wait_for_timeout(1500)
    pg.get_by_label("วันก่อนหน้า").click(); pg.wait_for_selector("text=ค่าแรงคนงาน"); pg.wait_for_timeout(1500)
    if not pg.locator(".wcard").count(): pg.locator("button.chead", has_text="ค่าแรงคนงาน").click(); pg.wait_for_selector(".wcard")
    check("เปิดหน้าใหม่ ยอด/ค่ากลับมาเหมือนเดิม", ([bal(pg, n) for n in "กขคจ"], inp(pg, "ก", "จ่าย").input_value()) == (["ค้างเบิก 200", "ค้างเบิก 700", "รวมฝาก 200", "ค้างเบิก 600"], "1000"), [bal(pg, n) for n in "กขคจ"])
    # 25 ธ.ค. 2569: ค่าเหมือนเดิม = ปุ่มเขียวกดไม่ได้ → แตะทุกคน (เปลี่ยนแล้วใส่กลับ) + แก้หมายเหตุ ก ให้บันทึกซ้ำได้
    for n in "กข": o = inp(pg, n, "จ่าย").input_value(); inp(pg, n, "จ่าย").fill("1"); inp(pg, n, "จ่าย").fill(o)
    inp(pg, "ก", "หมายเหตุ").fill("แก้หมายเหตุ")
    for n in "คจ": o = inp(pg, n, "รับเงิน").input_value(); inp(pg, n, "รับเงิน").fill("1"); inp(pg, n, "รับเงิน").fill(o)
    pg.locator(".wsave").click(); wait_post(pg)
    check("บันทึกซ้ำ ไม่ซ้ำซ้อน", (len(db(pg, "staff_wage_payments")), len(db(pg, "staff_advances"))) == (len(P), len(V)))
    J2 = jr(pg); check("บันทึกซ้ำ ใบบัญชีเหมือนเดิม", {k: sorted(v) for k, v in J2.items()} == {k: sorted(v) for k, v in J.items()}, (J, J2))
    # ข ยกเลิกมา → ลบค่าแรงวันนั้น
    row(pg, "ข").locator("input[type=checkbox]").uncheck(); pg.locator(".wsave").click(); wait_post(pg)
    A = {a["employee_id"]: a for a in db(pg, "staff_attendance")}
    check("ข เอาติ๊กออก → ไม่มีค่าแรงวันนี้ · ยอดกลับเป็นค้างเบิก 1,000", ("e2" not in A, bal(pg, "ข")) == (True, "ค้างเบิก 1,000"), (A.get("e2"), bal(pg, "ข")))
    J3 = jr(pg); check("ใบ M หายไป · ใบ B ยังเป็น 500", ("M" not in J3, amt.__call__ and sum(x[1] for x in J3.get("B", []) if x[0] == "6010-LS")) == (True, 500), J3)
    # จัดการพนักงาน: เพิ่มคน (รายวัน)
    pg.get_by_role("button", name="จัดการพนักงาน").click()
    pg.locator(".wcard .addrow input.a-name").fill("ใหม่"); pg.locator(".wcard .addrow input.a-unit").fill("350"); pg.locator(".wcard .addrow button.addbtn").click(); pg.wait_for_timeout(500)
    E = [e for e in pg.evaluate("window.__db")["employees"] if e["name"] == "ใหม่"]
    check("เพิ่มพนักงานใหม่ เป็นรายวัน 350 · ขึ้นในการ์ด", len(E) == 1 and E[0]["pay_type"] == "daily" and E[0]["rate"] == 350 and E[0]["entity"] == "LS" and row(pg, "ใหม่").count() == 1, E)
    # ใหม่ มา + กดฝาก (ไม่มีค้างเบิก) → ฝากทั้งวัน = ใบ K Dr 6010 / Cr 2020
    row(pg, "ใหม่").locator("input[type=checkbox]").check(); row(pg, "ใหม่").locator(".wdep").click()
    check("ใหม่ กดฝาก → ฝาก 350", bal(pg, "ใหม่") == "รวมฝาก 350", bal(pg, "ใหม่"))
    pg.locator(".wsave").click(); wait_post(pg)
    J4 = jr(pg); kk = J4.get("K", [])
    check("ใบ K: ฝากค่าแรง Dr 6010 / Cr 2020 350", (sum(x[1] for x in kk if x[0] == "6010-LS"), sum(x[2] for x in kk if x[0] == "2020-LS")) == (350, 350), J4)
    check("ใบ B ยังเป็น 500 (ฝากไม่ออกลิ้นชัก)", sum(x[2] for x in J4.get("B", []) if x[0] == "1010-LS") == 500, J4.get("B"))
    pg.set_viewport_size({"width": 375, "height": 900}); pg.screenshot(path="/tmp/th/ls_wage_phone.png", full_page=True)
    pg.set_viewport_size({"width": 820, "height": 1100}); row(pg, "ก").screenshot(path="/tmp/th/ls_wage_ipad_row.png")
    real = [e for e in errs if "Warning:" not in e]
    check("ไม่มี error ในหน้า", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
