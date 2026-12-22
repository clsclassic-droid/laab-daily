# ทดสอบ (18 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 20:59): ยอดโอนคิดจากยอดธนาคาร + ถอนเงินธนาคารออก
#  · ร้านลาบ: ยอดตั้งต้น = ยอดปิดวันก่อน · ยอดโอน = ปิด − ตั้งต้น − เงินเข้าอื่น + เงินออก (ถอนออก/จ่ายโอนคลังกลาง) · เติมช่องเงินโอน (อ่านอย่างเดียว)
#    ถอนออก → ใบ -N Dr 3020 / Cr 1020 · ติดลบ = ไม่เติม · ขาดวันจด = เตือน · ไม่มียอดตั้งต้น = บอกให้กรอก
#  · เกด: มีช่องเงินโอน (เข้าบัญชีเกด) + การ์ดยอดธนาคาร · ปิดยอดแล้วบันทึกยอดธนาคาร/ยอดโอน/ใบถอนออก
#  · ซัน (20 ธ.ค. 2569): ไม่มีการ์ด · เงินโอนเข้าบัญชีโรงงาน → ซัน Dr 1143-GBS · FT ใบ GBS-YYMMDD-T Dr 1020-FT / Cr 2105-FT
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-18"
def je(i, d, st, desc, lines): return {"id": i, "entity": "LS", "entry_date": d, "voucher_no": "V" + i, "description": desc, "source_type": st, "source_id": None,
                                       "journal_lines": [{"account_code": a, "debit": dr, "credit": cr} for a, dr, cr in lines]}
def lseed(prev):
    return {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [],
            "cash_counts": prev, "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}],
            "journal_entries": [je("1", D, "wh_purchase", "ซื้อ น้ำแข็ง 10 ถุง (พี่ผึ้ง)", [("5070-LS", 200, 0), ("1020-LS", 0, 200)]),
                                je("2", D, "wh_pay", "จ่ายแทน: ซื้อ ตับหมู 1 กก. (พี่ผึ้ง)", [("3010-LS", 100, 0), ("1020-LS", 0, 100)])]}
def fill(pg, sel, v):
    el = pg.locator(sel); el.click(); el.fill(v); pg.locator("body").click(position={"x": 5, "y": 5}); pg.wait_for_timeout(250)
with sync_playwright() as p:
    b, pg, errs = open_page(p, lseed([{"id": "c0", "entity": "LS", "count_date": "2026-12-17", "bank_close": 10000, "counted_cash": 1000},
                                   {"id": "cD", "entity": "LS", "count_date": D, "bank_out": 1, "grab_in": 1, "thai_in": 1}]), {},   # 22 ธ.ค. (DB 61): ช่องเดิมโชว์เฉพาะวันที่เคยกรอกไว้แล้ว
                           
                            "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(600)
    card = pg.locator("#bank-card")
    check("การ์ดยอดโอน + ยกมาจาก 17 ธ.ค.", "ยกมาจาก" in card.inner_text(), card.inner_text()[:200])
    fill(pg, "#bank-close", "15000"); fill(pg, "#bank-out", "2000")
    t = card.inner_text()
    check("ยอดโอน = 15000−10000+2000+300 = 7,300", "7,300" in card.locator(".cashsum").inner_text(), t)
    check("ช่องเงินโอน = 7,300 อ่านอย่างเดียว", pg.locator("#r-transfer").input_value() == "7,300" and pg.locator("#r-transfer").get_attribute("readonly") is not None,
          pg.locator("#r-transfer").input_value())
    db = pg.evaluate("window.__db")
    cc = [c for c in db["cash_counts"] if c["count_date"] == D]
    check("บันทึก bank_close 15000 · bank_out 2000", cc and cc[0].get("bank_close") == 15000 and cc[0].get("bank_out") == 2000, cc)
    ds = [s for s in db["daily_sales"] if s["sale_date"] == D and s["channel"] == "transfer"]
    check("daily_sales เงินโอน 7300", ds and ds[0]["amount"] == 7300, ds)
    def item(i): return pg.locator("#bank-items .bankitem").nth(i)
    pg.locator("#bank-item-add").click(); pg.wait_for_timeout(150)
    item(0).locator("select").select_option("other"); item(0).locator("input").nth(0).fill("500"); item(0).locator("input").nth(1).fill("โอนผิด"); pg.wait_for_timeout(250)
    check("รายการอื่นๆ +500 → 6,800", "6,800" in card.locator(".cashsum").inner_text(), card.inner_text())
    check("โอนจ่ายจากบัญชีนี้: พี่ผึ้ง (2 รายการ) ยอดบิล 300", "พี่ผึ้ง (2 รายการ)" in pg.locator("#bank-pays").inner_text() and "300" in pg.locator("#bank-pays").inner_text(), pg.locator("#bank-pays").inner_text() if pg.locator("#bank-pays").count() else "")
    pg.wait_for_timeout(2800)
    db = pg.evaluate("window.__db")
    nj = [e for e in db["journal_entries"] if "ถอนเงินธนาคารออก" in (e.get("description") or "")]
    lines = [l for l in db["journal_lines"] if nj and l.get("entry_id") == nj[0]["id"]]
    check("ใบถอนออก Dr 3020-LS 2000 / Cr 1020-LS 2000", nj and sorted((l["account_code"], l["debit"], l["credit"]) for l in lines) == [("1020-LS", 0, 2000), ("3020-LS", 2000, 0)], (nj, lines))
    ra = [e for e in db["journal_entries"] if e.get("description") == "บันทึกรายได้ประจำวัน"]
    rl = [l for l in db["journal_lines"] if ra and l.get("entry_id") == ra[0]["id"] and l["account_code"] == "1020-LS"]
    check("ใบรายได้ Dr 1020-LS 6800", rl and rl[0]["debit"] == 6800, rl)
    # 19 ธ.ค.: Grab/ไทยช่วยไทยเข้าบัญชีอื่น → ไม่หักในการ์ด · ใบ H/J ลง 1021/1022 · ถอนออกจากบัญชี Grab ไม่นับในการ์ด
    item(0).locator("button").click(); pg.wait_for_timeout(200)
    fill(pg, "#bank-close", "15000"); fill(pg, "#c-grabin", "800"); fill(pg, "#c-thaiin", "100")
    check("Grab/ไทยช่วยไทยโอนเข้า ไม่หักยอดโอน (ยังเป็น 7,300)", "7,300" in card.locator(".cashsum").inner_text(), card.inner_text())
    pg.locator("#bank-out-from").select_option("grab"); pg.wait_for_timeout(300)
    check("ถอนออกจากบัญชี Grab → การ์ดไม่นับ (5,300)", "5,300" in card.locator(".cashsum").inner_text(), card.inner_text())
    pg.wait_for_timeout(2800)
    db = pg.evaluate("window.__db")
    def jl(desc):
        e = [x for x in db["journal_entries"] if desc in (x.get("description") or "")]
        return sorted((l["account_code"], l["debit"], l["credit"]) for l in db["journal_lines"] if e and l.get("entry_id") == e[0]["id"])
    check("ใบ Grab โอนเข้า Dr 1021-LS", jl("Grab โอนเงินเข้า") == [("1021-LS", 800, 0), ("1030-LS", 0, 800)], jl("Grab โอนเงินเข้า"))
    check("ใบไทยช่วยไทย Dr 1022-LS", jl("ไทยช่วยไทยโอนเงินเข้า") == [("1022-LS", 100, 0), ("1031-LS", 0, 100)], jl("ไทยช่วยไทยโอนเงินเข้า"))
    check("ใบถอนออกจากบัญชี Grab Cr 1021-LS", jl("ถอนเงินธนาคารออก") == [("1021-LS", 0, 2000), ("3020-LS", 2000, 0)], jl("ถอนเงินธนาคารออก"))
    cc = [c for c in db["cash_counts"] if c["count_date"] == D]
    check("บันทึก bank_out_from = grab", cc and cc[0].get("bank_out_from") == "grab", cc)
    # 19 ธ.ค. 02:52: โอนจริง (ส่วนลด) + ดอกเบี้ย + ค่าธรรมเนียม
    fill(pg, "#bank-pays input.bankpay", "299.80")
    check("โอนจริง 299.80 → 5,299.80 + ส่วนลด 0.20", "5,299.80" in card.locator(".cashsum").inner_text() and "ส่วนลด 0.20" in pg.locator("#bank-pays").inner_text(), card.inner_text())
    pg.locator("#bank-item-add").click(); pg.wait_for_timeout(150)
    item(0).locator("input").nth(0).fill("35"); pg.wait_for_timeout(150)
    pg.locator("#bank-item-add").click(); pg.wait_for_timeout(150)
    item(1).locator("select").select_option("fee"); item(1).locator("input").nth(0).fill("10"); pg.wait_for_timeout(300)
    check("ดอกเบี้ย 35 ค่าธรรมเนียม 10 → 5,274.80", "5,274.80" in card.locator(".cashsum").inner_text(), card.inner_text())
    pg.wait_for_timeout(2800); db = pg.evaluate("window.__db")
    check("ใบ -O: Dr 1020 25.20 · Cr 4900 35.20 · Dr 6900 10", jl("รายการธนาคาร") == [("1020-LS", 25.2, 0), ("4900-LS", 0, 35.2), ("6900-LS", 10, 0)], jl("รายการธนาคาร"))
    cc = [c for c in db["cash_counts"] if c["count_date"] == D][0]
    check("บันทึก bank_pays / bank_items", cc.get("bank_pays") == {"พี่ผึ้ง": 299.8} and [x["t"] for x in cc.get("bank_items", [])] == ["interest", "fee"], (cc.get("bank_pays"), cc.get("bank_items")))
    fill(pg, "#bank-close", "7000")
    check("ติดลบ → เตือน + ช่องเงินโอนพิมพ์เองได้", "ยอดติดลบ" in card.inner_text() and pg.locator("#r-transfer").get_attribute("readonly") is None)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (ร้านลาบ)", not real, real[:5]); b.close()
    # ขาดวันจด
    b, pg, errs = open_page(p, lseed([{"id": "c0", "entity": "LS", "count_date": "2026-12-15", "bank_close": 10000}]), {},
                            "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(600)
    check("ขาดวันจด → เตือน", "ไม่ได้จดยอดธนาคารหลังวันที่" in pg.locator("#bank-card").inner_text())
    b.close()
    # วันแรก
    b, pg, errs = open_page(p, lseed([]), {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(600)
    check("ไม่มียอดตั้งต้น → บอกให้กรอก", "ยังไม่มียอดตั้งต้น" in pg.locator("#bank-card").inner_text())
    fill(pg, "#bank-open", "1000"); fill(pg, "#bank-close", "1250")
    check("วันแรก ตั้งต้น 1000 ปิด 1250 → 250 (+300 จ่ายโอน = 550)", pg.locator("#r-transfer").input_value() == "550", pg.locator("#r-transfer").input_value())
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (วันแรก)", not real, real[:5]); b.close()

    # ── เกด (การ์ดยอดธนาคารแบบเดิม · 20 ธ.ค. 2569 ซันเลิกใช้การ์ดนี้แล้ว) ──
    def it(i, n, cat, unit, prod=False): return {"id": i, "name": n, "category": cat, "unit": unit, "is_produced": prod, "is_active": True, "tier": 1, "sort_order": 1, "ft_product_id": None, "carries_over": True}
    gseed = {"inv_items": [it("s1", "ลูกชิ้นเนื้อปิ้ง", "ลูกชิ้นปิ้ง", "ไม้", True)],
             "inv_sale_items": [{"id": "si1", "entity": "GBK", "item_id": "s1", "price": 10, "var_cost": 0, "is_active": True, "sort_order": 1}],
             "inv_moves": [{"id": "m1", "move_date": D, "kind": "draw", "item_id": "s1", "qty": 100, "from_loc": "factory", "to_loc": "gbk", "created_at": D + "T01:00:00Z"}],
             "inv_counts": [], "daily_sales": [], "cash_counts": [{"id": "g0", "entity": "GBK", "count_date": "2026-12-17", "bank_close": 1000, "is_closed": True}, {"id": "gD", "entity": "GBK", "count_date": D, "opening_cash": 0, "bank_out": 1, "is_closed": False}],   # 22 ธ.ค. (DB 61): ช่องถอนออกโชว์เฉพาะวันที่เคยกรอกไว้แล้ว
             "items": [], "daily_purchases": [], "profiles": [], "ft_sales": [], "ft_products": [], "inv_purchases": [], "journal_lines": [],
             "journal_entries": [{"id": "w1", "entity": "GBK", "entry_date": D, "voucher_no": "WP-1", "description": "ซื้อ แก๊ส 1 ถัง (ร้านแก๊ส)", "source_type": "wh_purchase", "source_id": None,
                                  "journal_lines": [{"account_code": "6140-GBK", "debit": 400, "credit": 0}, {"account_code": "1020-GBK", "debit": 0, "credit": 400}]}],
             "employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": []}
    b, pg, errs = open_page(p, gseed, {}, "/gb/index.html?d=" + D + "&ent=GBK", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=บันทึกการย้ายของ"); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="ขาย", exact=True).first.click(); pg.wait_for_selector("#bank-card"); pg.wait_for_timeout(300)
    card = pg.locator("#bank-card")
    check("เกด: มีการ์ดยอดธนาคาร + ช่องเงินโอนเข้าบัญชีเกด", "ยกมาจาก" in card.inner_text() and pg.locator("text=เงินโอน (เข้าบัญชีเกด)").count() == 1)
    check("เกด: การ์ด ยอดโอนวันนี้ แยก ไม่มีแล้ว (อยู่ในการ์ดรับเงิน)", pg.locator("h2", has_text="ยอดโอนวันนี้").count() == 0 and pg.locator(".card", has_text="รับเงิน และปิดลิ้นชัก").locator("#bank-card").count() == 1)
    check("เกด: ป้าย ต้นงวด/ปลายงวด", "ยอดธนาคารต้นงวด" in card.inner_text() and "ยอดธนาคารปลายงวด" in card.inner_text(), card.inner_text())
    card.locator("tr", has_text="ยอดธนาคารปลายงวด").locator("input").fill("1500"); card.locator("tr", has_text="ถอนเงินธนาคารออก").locator("input").fill("200"); pg.wait_for_timeout(200)
    card.locator("tr.bankpay-row input").fill("390")
    pg.locator("#bank-item-add").click(); pg.wait_for_timeout(150)
    card.locator("tr.bankitem-row td.r input").fill("90"); pg.wait_for_timeout(200)
    # 1500 − 1000 − ดอกเบี้ย 90 + ถอนออก 200 + โอนจ่ายจริง 390 = 1,000
    check("เกด ยอดโอน = 1500−1000−90+200+390 = 1,000", "1,000" in card.locator("tr", has_text="= เงินโอนวันนี้").inner_text(), card.inner_text())
    kv = pg.locator(".card", has_text="รับเงิน และปิดลิ้นชัก")
    check("เกด ขายเงินสด = 1000−1000 = 0", kv.locator("tr", has_text="ขายเงินสด").inner_text().strip().endswith("0"), kv.inner_text())
    cnt = kv.locator("tr", has_text="เงินสดที่นับได้").locator("input"); cnt.fill("0"); cnt.blur(); pg.wait_for_timeout(1500)
    db = pg.evaluate("window.__db")
    cc = [c for c in db["cash_counts"] if c["entity"] == "GBK" and c["count_date"] == D]
    check("เกด ปิดยอด → บันทึก bank_close 1500 · bank_out 200", cc and cc[0].get("bank_close") == 1500 and cc[0].get("bank_out") == 200 and cc[0].get("is_closed"), cc)
    ds = sorted((s["channel"], s["amount"]) for s in db["daily_sales"] if s["entity"] == "GBK" and s["sale_date"] == D)
    check("เกด daily_sales โอน 1000", ("transfer", 1000) in ds, ds)
    nj = [e for e in db["journal_entries"] if e.get("voucher_no") == "GBK-261218-N"]
    lines = [l for l in db["journal_lines"] if nj and l.get("entry_id") == nj[0]["id"]]
    check("เกด ใบ N Dr 3020-GBK / Cr 1020-GBK 200", nj and sorted((l["account_code"], l["debit"], l["credit"]) for l in lines) == [("1020-GBK", 0, 200), ("3020-GBK", 200, 0)], (nj, lines))
    aj = [e for e in db["journal_entries"] if e.get("voucher_no") == "GBK-261218-A"]
    al = [l for l in db["journal_lines"] if aj and l.get("entry_id") == aj[0]["id"] and l["account_code"] == "1020-GBK"]
    check("เกด ใบขาย Dr 1020-GBK 1000", al and al[0]["debit"] == 1000, al)
    oj = [e for e in db["journal_entries"] if e.get("voucher_no") == "GBK-261218-O"]
    ol = sorted((l["account_code"], l["debit"], l["credit"]) for l in db["journal_lines"] if oj and l.get("entry_id") == oj[0]["id"])
    check("เกด ใบ O: ส่วนลด 10 + ดอกเบี้ย 90 → Dr 1020 100 / Cr 4900 100", ol == [("1020-GBK", 100, 0), ("4900-GBK", 0, 100)], ol)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (เกด)", not real, real[:5]); b.close()
    # ── ซัน (20 ธ.ค. 2569 DB 53): ไม่มีการ์ดยอดธนาคาร · กรอกเงินโอนเอง "เข้าบัญชีโรงงาน" · ซัน Dr 1143-GBS · FT Dr 1020-FT / Cr 2105-FT ──
    D2 = "2026-12-20"
    sseed = dict(gseed); sseed["inv_moves"] = [dict(gseed["inv_moves"][0], move_date=D2, created_at=D2 + "T01:00:00Z", to_loc="gbs")]
    sseed["inv_sale_items"] = [dict(gseed["inv_sale_items"][0], entity="GBS")]
    sseed["cash_counts"] = []; sseed["journal_entries"] = [{"id": "fo", "entity": "FT", "entry_date": D2, "voucher_no": "GBS-261220-T", "description": "เก่า", "source_type": "gb_tr_ft", "source_id": None,
                                  "journal_lines": [{"account_code": "1020-FT", "debit": 1, "credit": 0}, {"account_code": "2105-FT", "debit": 0, "credit": 1}]}]
    b, pg, errs = open_page(p, sseed, {}, "/gb/index.html?d=" + D2 + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=บันทึกการย้ายของ"); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="ขาย", exact=True).first.click(); pg.wait_for_selector("text=รับเงิน และปิดลิ้นชัก"); pg.wait_for_timeout(300)
    check("ซัน: ไม่มีการ์ดยอดธนาคาร", pg.locator("#bank-card").count() == 0)
    kv = pg.locator(".card", has_text="รับเงิน และปิดลิ้นชัก")
    trow = kv.locator("tr", has_text="เงินโอน (เข้าบัญชีโรงงาน)")
    check("ซัน: ช่อง เงินโอน (เข้าบัญชีโรงงาน) กรอกเองได้", trow.count() == 1 and trow.locator("input").count() == 1, kv.inner_text())
    trow.locator("input").fill("300"); pg.wait_for_timeout(200)
    check("ซัน ขายเงินสด = 1000−300 = 700", kv.locator("tr", has_text="ขายเงินสด").inner_text().strip().endswith("700"), kv.inner_text())
    cnt = kv.locator("tr", has_text="เงินสดที่นับได้").locator("input"); cnt.fill("700"); cnt.blur(); pg.wait_for_timeout(1500)
    db = pg.evaluate("window.__db")
    ds = sorted((s["channel"], s["amount"]) for s in db["daily_sales"] if s["entity"] == "GBS" and s["sale_date"] == D2)
    check("ซัน daily_sales โอน 300 เงินสด 700", ("transfer", 300) in ds and ("cash", 700) in ds, ds)
    aj = [e for e in db["journal_entries"] if e.get("voucher_no") == "GBS-261220-A"]
    al = sorted((l["account_code"], l["debit"], l["credit"]) for l in db["journal_lines"] if aj and l.get("entry_id") == aj[0]["id"])
    check("ซัน ใบขาย Dr 1143-GBS 300 (ไม่ใช่ 1020-GBS)", ("1143-GBS", 300, 0) in al and not any(a == "1020-GBS" for a, _, _ in al), al)
    tj = [e for e in db["journal_entries"] if e.get("voucher_no") == "GBS-261220-T"]
    tl = sorted((l["account_code"], l["debit"], l["credit"]) for l in db["journal_lines"] if tj and l.get("entry_id") == tj[0]["id"])
    check("ใบโรงลูกชิ้น GBS-261220-T ใบเดียว (ลบใบเก่า) entity FT · Dr 1020-FT / Cr 2105-FT 300",
          len(tj) == 1 and tj[0]["entity"] == "FT" and tj[0]["source_type"] == "gb_tr_ft" and tl == [("1020-FT", 300, 0), ("2105-FT", 0, 300)], (tj, tl))
    pg.get_by_role("button", name="ปลดล็อก").first.click(); pg.wait_for_timeout(1500)
    db = pg.evaluate("window.__db")
    check("ปลดล็อก → ใบ T ฝั่งโรงลูกชิ้นถูกลบ", not [e for e in db["journal_entries"] if e.get("voucher_no") == "GBS-261220-T"])
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (ซันโอนเข้าบัญชีโรงงาน)", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
