# ทดสอบ: การ์ดค่าแรงซัน/เกดแบบใหม่ (13 ธ.ค. 2569) — แบบเดียวกับโรงลูกชิ้น · เงินออกลิ้นชัก · ลงบัญชี postDay (W/X/Y/Z)
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def emp(i, n, r=400, ent="GBS"): return {"id": i, "entity": ent, "name": n, "rate": r, "is_active": True}
def att(i, e, d, amt, de, ent="GBS"): return {"id": i, "entity": ent, "work_date": d, "employee_id": e, "amount": amt, "deferred": de, "advance_deducted": 0}
# ก ฝาก 300 · ข ค้างเบิก 1,000 · ค ฝาก 2,000 + ค้างเบิก 1,500 · จ ฝาก 400 · เกด (GBK) ไม่ขึ้นหน้าซัน
seed = {"employees": [emp("e1", "ก"), emp("e2", "ข"), emp("e3", "ค"), emp("e5", "จ"), emp("k1", "เกด", 480, "GBK")],
  "staff_attendance": [att("a1", "e1", "2026-12-03", 300, True), att("a3", "e3", "2026-12-03", 2000, True), att("a5", "e5", "2026-12-03", 400, True)],
  "staff_wage_payments": [],
  "staff_advances": [{"id": "v2", "entity": "GBS", "advance_date": "2026-12-05", "employee_id": "e2", "amount": 1000, "payment_method": "cash"},
                     {"id": "v3", "entity": "GBS", "advance_date": "2026-12-05", "employee_id": "e3", "amount": 1500, "payment_method": "cash"}],
  "journal_entries": [], "journal_lines": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def db(pg, t): return [r for r in pg.evaluate("window.__db")[t] if r.get("work_date", r.get("pay_date", r.get("advance_date"))) == D and r.get("entity") == "GBS"]
def row(pg, n): return pg.locator(".wage-row", has=pg.locator(".wage-name", has_text=re.compile("^" + n + "$"))).first
def inp(pg, n, lab): return row(pg, n).locator(f"input[aria-label='{lab}']")
def bal(pg, n): return row(pg, n).locator(".wage-bal").inner_text().strip()
def jr(pg):
    d = pg.evaluate("window.__db"); E = {e["id"]: e for e in d["journal_entries"] if e["entity"] == "GBS" and e["entry_date"] == D}
    out = {}
    for l in d["journal_lines"]:
        e = E.get(l["entry_id"])
        if e: out.setdefault(e["voucher_no"][-1], []).append((l["account_code"], l["debit"], l["credit"]))
    return out
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/gb/index.html?d=" + D + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=ลูกชิ้นปิ้ง"); pg.get_by_role("button", name="รายจ่าย", exact=True).click()
    pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)"); pg.wait_for_timeout(300)
    body = pg.inner_text("body")
    check("เอาปุ่มจ่ายแล้ว/ฝากไว้ · จ่ายที่ฝาก · เบิกเงิน ออก", all(x not in body for x in ["จ่ายแล้ว", "ฝากไว้", "จ่ายที่ฝาก", "เบิกเงิน"]))
    check("หน้าซัน ไม่มีชื่อเกด", row(pg, "เกด").count() == 0)
    check("ไม่ติ๊ก → มีแค่ช่องรับเงิน", [x.get_attribute("aria-label") for x in row(pg, "จ").locator("input:not([type=checkbox])").all()] == ["รับเงิน"])
    check("ยอดเริ่ม ก ฝาก 300 · ข ค้างเบิก 1,000 · ค ฝาก 500 · จ ฝาก 400", [bal(pg, n) for n in "กขคจ"] == ["รวมฝาก 300", "ค้างเบิก 1,000", "รวมฝาก 500", "รวมฝาก 400"], [bal(pg, n) for n in "กขคจ"])
    for n in "กข": row(pg, n).locator("input[type=checkbox]").check()
    check("ติ๊กมา → จ่ายขึ้น 400", inp(pg, "ก", "จ่าย").input_value() == "400")
    inp(pg, "ก", "ค่าแรงพิเศษ").fill("100"); inp(pg, "ก", "หมายเหตุ").fill("OT")
    check("พิเศษ 100 → จ่าย 500", inp(pg, "ก", "จ่าย").input_value() == "500")
    inp(pg, "ก", "จ่าย").fill("1000")
    check("ก จ่าย 1,000 → ค้างเบิก 200", bal(pg, "ก") == "ค้างเบิก 200", bal(pg, "ก"))
    inp(pg, "ข", "หัก").fill("100"); row(pg, "ข").locator(".wage-dep").click()
    check("ข หัก 100 + กดฝาก → จ่าย 0 · ค้างเบิก 700", (inp(pg, "ข", "จ่าย").input_value(), bal(pg, "ข")) == ("0", "ค้างเบิก 700"), bal(pg, "ข"))
    inp(pg, "ค", "รับเงิน").fill("300"); inp(pg, "จ", "รับเงิน").fill("1000")
    check("ค รับ 300 → ฝาก 200 · จ รับ 1,000 → ค้างเบิก 600", (bal(pg, "ค"), bal(pg, "จ")) == ("รวมฝาก 200", "ค้างเบิก 600"), (bal(pg, "ค"), bal(pg, "จ")))
    foot = pg.locator(".wage-cards > p").inner_text()
    check("รวมค่าแรง 800 · จ่ายจากลิ้นชัก 2,300", "800" in foot and "2,300" in foot, foot)
    pg.locator(".wage-card button.save").click(); pg.wait_for_timeout(1200)
    A = {a["employee_id"]: a for a in db(pg, "staff_attendance")}
    P = db(pg, "staff_wage_payments"); V = db(pg, "staff_advances")
    def s(rows, e, off=False): return sum(r["amount"] for r in rows if r["employee_id"] == e and bool(r.get("is_offset")) == off)
    check("ก: amount 500 extra 100 · จ่ายฝาก 300 · เบิก 200", (A["e1"]["amount"], A["e1"]["extra_amount"], A["e1"]["note"], s(P, "e1"), s(V, "e1")) == (500, 100, "OT", 300, 200), (A.get("e1"), P, V))
    check("ข: amount 300 deduct 100 · หักเบิก 300", (A["e2"]["amount"], A["e2"]["deduct_amount"], A["e2"]["deferred"], A["e2"]["advance_deducted"]) == (300, 100, False, 300), A.get("e2"))
    check("ค: จ่ายที่ฝาก 300 + คู่หักลบ 1,500", (s(P, "e3"), s(P, "e3", True), s(V, "e3", True)) == (300, 1500, -1500), (P, V))
    check("จ: จ่ายที่ฝาก 400 + เบิก 600", (s(P, "e5"), s(V, "e5")) == (400, 600), (P, V))
    J = jr(pg)
    def amt(v, code, side): return sum(x[1 if side == "dr" else 2] for x in J.get(v, []) if x[0] == code)
    check("ใบ W: 6010 800 · หักคืนเบิก 300 · จ่ายสด 500", (amt("W", "6010-GBS", "dr"), amt("W", "1032-GBS", "cr"), amt("W", "1010-GBS", "cr")) == (800, 300, 500), J.get("W"))
    check("ใบ X: จ่ายที่ฝาก 1,000 (ไม่นับคู่หักลบ)", amt("X", "2020-GBS", "dr") == 1000, J.get("X"))
    check("ใบ Y: เบิก 800 (ไม่นับคู่หักลบ)", amt("Y", "1032-GBS", "dr") == 800, J.get("Y"))
    check("ใบ Z: หักลบ 2020/1032 1,500", (amt("Z", "2020-GBS", "dr"), amt("Z", "1032-GBS", "cr")) == (1500, 1500), J.get("Z"))
    check("ลิ้นชักออก = 500 + 1,000 + 800 = 2,300", amt("W", "1010-GBS", "cr") + amt("X", "1010-GBS", "cr") + amt("Y", "1010-GBS", "cr") == 2300)
    check("ทุกใบสมดุล", all(abs(sum(x[1] for x in L) - sum(x[2] for x in L)) < 0.01 for L in J.values()), J)
    check("หลังบันทึก ยอดตรง", [bal(pg, n) for n in "กขคจ"] == ["ค้างเบิก 200", "ค้างเบิก 700", "รวมฝาก 200", "ค้างเบิก 600"], [bal(pg, n) for n in "กขคจ"])
    check("โหลดใหม่ ค่ากลับมาครบ", (inp(pg, "ก", "จ่าย").input_value(), inp(pg, "ข", "จ่าย").input_value(), inp(pg, "จ", "รับเงิน").input_value()) == ("1000", "0", "1000"))
    # 25 ธ.ค. 2569: ค่าเหมือนเดิม = ปุ่มเขียวกดไม่ได้ → แตะทุกคน (เปลี่ยนแล้วใส่กลับ) + แก้หมายเหตุ ก ให้บันทึกซ้ำได้
    for n in "กข": o = inp(pg, n, "จ่าย").input_value(); inp(pg, n, "จ่าย").fill("1"); inp(pg, n, "จ่าย").fill(o)
    inp(pg, "ก", "หมายเหตุ").fill("แก้หมายเหตุ")
    for n in "คจ": o = inp(pg, n, "รับเงิน").input_value(); inp(pg, n, "รับเงิน").fill("1"); inp(pg, n, "รับเงิน").fill(o)
    pg.locator(".wage-card button.save").click(); pg.wait_for_timeout(1200)
    check("บันทึกซ้ำ ไม่ซ้ำซ้อน", (len(db(pg, "staff_wage_payments")), len(db(pg, "staff_advances"))) == (len(P), len(V)))
    J2 = jr(pg); check("บันทึกซ้ำ ใบบัญชีเหมือนเดิม", {k: sorted(v) for k, v in J2.items()} == {k: sorted(v) for k, v in J.items()}, (J, J2))
    pg.set_viewport_size({"width": 375, "height": 900}); pg.screenshot(path="/tmp/th/gb_wage_phone.png", full_page=True)
    check("ไม่มี error ในหน้า", not errs, errs[:3]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
