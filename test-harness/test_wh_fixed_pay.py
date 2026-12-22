# ทดสอบ (22 ธ.ค. 2569 ข้อ 5 · DB 62): คชจ.คงที่ เลือกบัญชีที่จ่าย + การ์ดยอดโอนนับถูกร้าน
from playwright.sync_api import sync_playwright
from common import *
D = "2027-01-14"; P = "2027-01"; PB = "pb1"
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def me(i, e, code, amt, how="cash", per=P, **k): return {"id": i, "entity": e, "period": per, "account_code": f"{code}-{e}", "amount": amt, "payment_method": how, "is_closed": False, "pay_date": None, "pay_entity": None, "personal_bank_id": None, **k}
E5 = ["LS", "NS", "FT", "GBS", "GBK"]
base = {"accounts": [{"code": f"{b}-{e}", "name": b, "entity": e} for b in ("6110", "6120", "6130") for e in E5], "fixed_subs": [], "fixed_sub_amounts": [],
  "personal_banks": [{"id": PB, "name": "บัญชี เอก", "sort": 0, "is_active": True, "created_at": "2026-12-01"}]}
rpcs = lambda pg, n: [l["args"] for l in pg.evaluate("window.__log") if l["op"] == "rpc" and l["name"] == n]
with sync_playwright() as p:
    s = {**base, "monthly_expenses": [me("n1", "NS", "6120", 2579.81), me("n2", "NS", "6130", 14262.35), me("g1", "GBS", "6110", 500), me("p1", "LS", "6110", 9000, "transfer", "2026-12", pay_entity="NS", pay_date="2026-12-05")],
         "home_fixed": [{"id": "h1", "period": P, "kind": "elec", "amount": 700, "payment_method": "cash", "pay_date": None, "pay_entity": None, "personal_bank_id": None}]}
    b, pg, errs = open_page(p, s, {}, "/wh/index.html?tab=fixed&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("table.fxt"); pg.wait_for_timeout(400)
    sel = lambda row, col: pg.locator("table.fxt tbody tr", has=pg.locator("th", has_text=row)).first.locator("td").nth(col).locator(".fxpay select")
    row = lambda i, t="monthly_expenses": [x for x in pg.evaluate("window.__db")[t] if x["id"] == i][0]
    def pick(r, c, v): sel(r, c).select_option(v); pg.wait_for_timeout(500)
    opts = sel("ค่าไฟ", 1).locator("option").all_inner_texts()
    check("ตัวเลือกครบ", opts == ["เงินสดร้านนี้", "กองกลาง", "บัญชีร้านลาบ", "บัญชีร้านก๋วยเตี๋ยว", "บัญชีโรงงาน", "บัญชีเกด", "บัญชีส่วนตัว · บัญชี เอก"], opts)
    pick("ค่าไฟ", 1, "NS"); r = row("n1"); check("บัญชีร้านตัวเอง", r["payment_method"] == "transfer" and r["pay_entity"] == "NS" and r["pay_date"] == D, r)
    pick("ค่าน้ำ", 1, "LS"); r = row("n2"); check("บัญชีร้านอื่น", r["pay_entity"] == "LS" and r["pay_date"] == D and r["amount"] == 14262.35, r)
    pick("ค่าเช่า", 3, "ME:" + PB); r = row("g1"); check("บัญชีส่วนตัว", r["personal_bank_id"] == PB and r["pay_entity"] is None, r)
    n = len(rpcs(pg, "wh_post_monthly")); check("ลงบัญชีทุกครั้ง", n == 3, n)
    pick("ค่าไฟ", 5, "NS"); r = row("h1", "home_fixed"); check("บ้านโอนจากบัญชีร้าน + ลงใบ", r["pay_entity"] == "NS" and r["pay_date"] == D and len(rpcs(pg, "wh_post_home_fixed")) == 1, r)
    pg.locator(".fx").screenshot(path="/tmp/th/fixed_pay.png")
    cut = pg.evaluate("[...document.querySelectorAll('.fxt input.num')].filter(i=>i.value&&i.scrollWidth>i.clientWidth+1).map(i=>i.value)")
    check("ยอดไม่โดนตัด", cut == [], cut); check("ไม่ล้นจอ iPad", pg.evaluate("document.documentElement.scrollWidth") <= 820)
    out = pg.evaluate("[...document.querySelectorAll('.fxt td')].filter(t=>[...t.querySelectorAll('.fxpay,.fxpd,.fxpd input')].some(x=>x.getBoundingClientRect().right>t.getBoundingClientRect().right+1)).length"); check("ป้าย/วันที่ไม่ล้นช่อง", out == 0, out)
    pick("ค่าน้ำ", 1, "pool"); r = row("n2"); check("กองกลาง ล้างบัญชี/วันที่", r["payment_method"] == "pool" and r["pay_entity"] is None and r["pay_date"] is None, r)
    pick("ค่าเช่า", 3, "cash"); r = row("g1"); check("กลับเงินสด ล้างบัญชีส่วนตัว", r["payment_method"] == "cash" and r["personal_bank_id"] is None, r)
    pg.locator("button", has_text="ใช้ยอดเดือนก่อน").click(); pg.wait_for_timeout(700)
    c = [x for x in pg.evaluate("window.__db.monthly_expenses") if x["entity"] == "LS" and x["period"] == P]
    check("ใช้ยอดเดือนก่อน จำบัญชีเดิม วันที่ = วันนี้", len(c) == 1 and c[0]["pay_entity"] == "NS" and c[0]["pay_date"] == D, c)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300); check("มือถือไม่ล้นจอ", pg.evaluate("document.documentElement.scrollWidth") <= 392)
    pg.locator(".fx .segbar button", has_text="ก๋วยเตี๋ยว").click(); pg.wait_for_timeout(200); pg.locator(".fx").screenshot(path="/tmp/th/fixed_pay_m.png")
    real = [e for e in errs if "Warning:" not in e and "rpc" not in e]; check("ไม่มี error", not real, real[:4]); b.close()
    # การ์ดยอดโอนร้านลาบ: นับเฉพาะที่โอนจากบัญชีร้านลาบ
    s = {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [], "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "journal_entries": [],
      "settings": [{"entity": "LS", "grab_commission_pct": 30}], "cash_counts": [{"id": "c0", "entity": "LS", "count_date": "2027-01-13", "bank_close": 10000, "counted_cash": 0}],
      "monthly_expenses": [me("1", "LS", "6110", 1, "transfer", pay_date=D, pay_entity="LS"), me("2", "NS", "6110", 20, "transfer", pay_date=D, pay_entity="LS"), me("3", "LS", "6120", 4000, "transfer", pay_date=D, pay_entity="NS"),
                           me("4", "LS", "6130", 5000, "transfer", pay_date=D, personal_bank_id=PB), me("5", "LS", "6310", 6000, "pool")],
      "home_fixed": [{"id": "h", "period": P, "kind": "elec", "amount": 300, "payment_method": "transfer", "pay_date": D, "pay_entity": "LS", "personal_bank_id": None}]}
    b, pg, errs = open_page(p, s, {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(700)
    el = pg.locator("#bank-close"); el.click(); el.fill("10000"); pg.locator("body").click(position={"x": 5, "y": 5}); pg.wait_for_timeout(400)
    t = pg.locator("#bank-card").inner_text(); v = pg.locator("#r-transfer").input_value()
    check("การ์ดร้านลาบ = 1+20+300 = 321", v == "321" and "จ่ายแทนก๋วยเตี๋ยว" in t and "จ่ายแทนบ้าน" in t, (v, t)); b.close()
print("สรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
