# ทดสอบ (24 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): แดชบอร์ดร้านลาบ/ก๋วยเตี๋ยว เดือนที่มีบัญชีเกิน 1,000 แถว ต้องคิดครบ (Supabase ตัดเหลือ 1,000 แถวไม่เตือน)
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def seed(ent):
    x = "-" + ent; jl = []; dp = []
    def ln(d, code, typ, grp, dr, cr):
        e = {"entry_date": d, "entity": ent, "source_type": "wh_purchase" if typ == "expense" else "sales"}
        jl.append({"id": "L%05d" % len(jl), "account_code": code, "debit": dr, "credit": cr, "accounts": {"account_type": typ, "cost_group": grp}, "accounts.account_type": typ,
                   "journal_entries": e, **{"journal_entries." + k: v for k, v in e.items()}})
    for i in range(1200): ln("2026-12-%02d" % (i % 20 + 1), "5010" + x, "expense", "food", 100, 0)       # 120,000
    for i in range(1200): ln("2026-12-%02d" % (i % 20 + 1), "3010" + x, "equity", None, 0, 100)
    for i in range(20): ln("2026-12-%02d" % (i + 1), "4010" + x, "revenue", None, 0, 10700)                  # 214,000 อยู่แถวหลังสุด
    ds = [{"id": "s%d" % i, "entity": ent, "sale_date": "2026-12-%02d" % (i + 1), "channel": "cash", "amount": 10700, "commission_amount": 0} for i in range(20)]
    base = {k: [] for k in "staff_attendance staff_wage_payments staff_advances employees payroll_months cash_counts daily_purchases items vendors monthly_expenses vendor_payments inv_purchases".split()}
    je = [{"id": "e%d" % i, "entity": ent, "entry_date": "2026-12-%02d" % (i + 1), "voucher_no": "RJ%d" % i, "source_type": "sales", "journal_lines": []} for i in range(20)]
    return {**base, "journal_lines": jl, "journal_entries": je, "daily_sales": ds, "settings": [{"entity": ent, "grab_commission_pct": 0}]}
with sync_playwright() as p:
    for ent, html, pat in [("LS", "laab.html", "**/__laab.js*"), ("NS", "ns.html", "**/__laab.js*")]:
        s, port = serve(); b = p.chromium.launch(); pg = b.new_page(viewport={"width": 820, "height": 1100})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("dialog", lambda d: d.accept())
        pg.clock.set_fixed_time("2026-12-24T05:00:00Z")
        pg.add_init_script("window.__seed=%s;window.__rpc={};" % json.dumps(seed(ent)))
        pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1") else r.abort())
        pg.route(pat, lambda r: r.fulfill(path="/tmp/th/laab.js", content_type="application/javascript"))
        pg.goto("http://127.0.0.1:%d/test-harness/%s?d=2026-12-24" % (port, html))
        pg.locator("button.navb", has_text="แดชบอร์ด").click()
        pg.wait_for_selector(".histrow:not(.prhead)", timeout=15000)
        r = [x.strip() for x in pg.locator(".histrow:not(.prhead)").last.locator("span").all_inner_texts()]
        check(ent + " ยอดขายครบ 214,000", r[1] == "214,000", r)
        check(ent + " รายจ่ายครบ 120,000", r[2] == "120,000", r)
        check(ent + " VAT 14,000 · กำไรหลังหัก VAT 80,000", r[3] == "14,000" and r[4] == "80,000", r)
        pg.wait_for_timeout(500); body = pg.locator("body").inner_text()
        check(ent + " ไม่มีข้อความโหลดไม่สำเร็จ", "โหลดข้อมูลไม่สำเร็จ" not in body and "ไม่ครบ (" not in body.replace("ข้อมูลยังไม่ครบ (", ""))
        check(ent + " กราฟรายวันรวมครบ 214,000", "เงินสด 214,000" in body)
        check(ent + " ไม่มี error", not errs, errs[:2]); b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
