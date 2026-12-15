# ทดสอบ: ซัน/เกด "กองกลางจ่ายแทน" (15 ธ.ค. 2569 DB 38 paid_by_pool) — ต้นทุนร้านนี้ · ไม่ออกลิ้นชัก · ใบบัญชี Cr 3010
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"
def emp(i, n, r=400): return {"id": i, "entity": "GBS", "name": n, "rate": r, "is_active": True}
# ก ปกติ (ลิ้นชัก) · ซ พี่ซัน กองกลางจ่าย · ร ไม่มา ฝาก 400 มารับเงิน กองกลางจ่าย
seed = {"employees": [emp("e1", "ก"), emp("e2", "ซ"), emp("e3", "ร")],
  "staff_attendance": [{"id": "a3", "entity": "GBS", "work_date": "2026-12-03", "employee_id": "e3", "amount": 400, "deferred": True, "advance_deducted": 0}],
  "staff_wage_payments": [], "staff_advances": [], "journal_entries": [], "journal_lines": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def db(pg, t): return [r for r in pg.evaluate("window.__db")[t] if r.get("work_date", r.get("pay_date", r.get("advance_date"))) == D and r.get("entity") == "GBS"]
def row(pg, n): return pg.locator(".wage-row", has=pg.locator(".wage-name", has_text=re.compile("^" + n + "$"))).first
def inp(pg, n, lab): return row(pg, n).locator(f"input[aria-label='{lab}']")
def pool(pg, n): return row(pg, n).locator(".wage-pool input")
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
    check("ไม่มา + ไม่รับเงิน → ไม่มีช่องกองกลาง", pool(pg, "ร").count() == 0)
    for n in "กซ": row(pg, n).locator("input[type=checkbox]").first.check()
    check("ติ๊กมา → มีช่องกองกลาง (ยังไม่ติ๊ก)", pool(pg, "ซ").count() == 1 and not pool(pg, "ซ").is_checked())
    pool(pg, "ซ").check(); inp(pg, "ร", "รับเงิน").fill("400"); pool(pg, "ร").check()
    foot = pg.locator(".wage-cards > p").inner_text()
    check("สรุป: ลิ้นชัก 400 · กองกลางจ่าย 800", "จ่ายจากลิ้นชักวันนี้ 400" in foot and "กองกลางจ่าย 800" in foot, foot)
    pg.locator(".wage-card button.save").click(); pg.wait_for_timeout(1200)
    A = {a["employee_id"]: a for a in db(pg, "staff_attendance")}; P = db(pg, "staff_wage_payments")
    check("บันทึก paid_by_pool: ก ไม่ · ซ ใช่", (A["e1"].get("paid_by_pool"), A["e2"].get("paid_by_pool")) == (False, True), A)
    check("ร: จ่ายที่ฝาก 400 กองกลาง", [(x["employee_id"], x["amount"], x.get("paid_by_pool")) for x in P] == [("e3", 400, True)], P)
    J = jr(pg)
    def amt(v, code, side): return sum(x[1 if side == "dr" else 2] for x in J.get(v, []) if x[0] == code)
    check("ใบ W: 6010 800 · ลิ้นชัก 400 · กองกลาง 3010 400", (amt("W", "6010-GBS", "dr"), amt("W", "1010-GBS", "cr"), amt("W", "3010-GBS", "cr")) == (800, 400, 400), J.get("W"))
    check("ใบ X: 2020 400 / 3010 400 (ไม่ออกลิ้นชัก)", (amt("X", "2020-GBS", "dr"), amt("X", "3010-GBS", "cr"), amt("X", "1010-GBS", "cr")) == (400, 400, 0), J.get("X"))
    check("ทุกใบสมดุล", all(abs(sum(x[1] for x in L) - sum(x[2] for x in L)) < 0.01 for L in J.values()), J)
    check("โหลดใหม่ ช่องกองกลางยังติ๊ก", pool(pg, "ซ").is_checked() and pool(pg, "ร").is_checked() and not pool(pg, "ก").is_checked())
    # เงินสดที่ควรมี (เมนูขาย) หักแค่ 400
    pg.get_by_role("button", name="ขาย", exact=True).click(); pg.wait_for_timeout(400)
    body = pg.inner_text("body")
    check("เมนูขาย: เงินออกลิ้นชัก 400 ไม่ใช่ 1,200", "1,200" not in body, re.findall(r".*ค่าแรง.*", body)[:3])
    # เอาติ๊กออก → กลับไป ลิ้นชัก
    pg.get_by_role("button", name="รายจ่าย", exact=True).click(); pg.wait_for_selector("text=ค่าแรง (เช็คชื่อ)")
    pool(pg, "ซ").uncheck(); pg.locator(".wage-card button.save").click(); pg.wait_for_timeout(1200)
    J = jr(pg)
    check("ยกเลิกกองกลาง ซ → ใบ W ลิ้นชัก 800", (amt("W", "1010-GBS", "cr"), amt("W", "3010-GBS", "cr")) == (800, 0), J.get("W"))
    pg.set_viewport_size({"width": 375, "height": 900}); pg.screenshot(path="/tmp/th/gb_wage_pool_phone.png", full_page=True)
    check("ไม่มี error ในหน้า", not errs, errs[:3]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
