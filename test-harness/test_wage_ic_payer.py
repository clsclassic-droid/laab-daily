# ทดสอบ (19 ธ.ค. 2569 DB 49): หน้าร้านลาบ เป็นร้านที่ลิ้นชักจ่ายค่าแรงแทนซัน → ขึ้นในรายจ่ายวันนี้ กลุ่ม "จ่ายค่าแรงแทนร้านอื่น" และหักเงินที่ควรมีในลิ้นชัก
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-18"
def seed(withic):
    je = [{"id": "w1", "entity": "LS", "entry_date": D, "voucher_no": "WG-261218-AAAA", "description": "จ่ายค่าแรงแทนซัน (ค้างรับ): พี่ซัน ค่าแรง", "source_type": "wage_ic", "source_id": "x1",
           "journal_lines": [{"account_code": "1145-LS", "debit": 400, "credit": 0}, {"account_code": "1010-LS", "debit": 0, "credit": 400}]}] if withic else []
    return {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [],
            "cash_counts": [], "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}], "journal_entries": je}
def expected(pg):
    t = pg.inner_text("body"); import re
    m = re.search(r"ควรมีในลิ้นชัก\n([\-\d,\.]+)", t); return m.group(1) if m else t[t.find("ควรมี")-50:t.find("ควรมี")+80]
with sync_playwright() as p:
    vals = []
    for w in (False, True):
        b, pg, errs = open_page(p, seed(w), {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
        pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(500)
        body = pg.inner_text("body")
        if w:
            check("มีกลุ่ม จ่ายค่าแรงแทนร้านอื่น (ค้างรับ) 400", "จ่ายค่าแรงแทนร้านอื่น" in body and "400" in body, [l for l in body.split("\n") if "ค่าแรง" in l][:6])
        vals.append(expected(pg))
        real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (%s)" % w, not real, real[:3]); b.close()
    def num(s):
        try: return float(str(s).replace(",", ""))
        except: return None
    check("เงินที่ควรมีในลิ้นชัก ลดลง 400", num(vals[0]) is not None and num(vals[1]) is not None and abs(num(vals[0]) - num(vals[1]) - 400) < 0.01, vals)
print("FAILS:", fails) if fails else print("ALL PASS")
if fails: raise SystemExit(1)
