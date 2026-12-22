# ทดสอบ บัญชีส่วนตัว ติดตามยอด (20 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย" 23:16 · DB 55)
#  · หน้ารายจ่าย: โอน → เลือกบัญชีส่วนตัวรายบัญชี (ME:<id>) → personal_bank_id · บัญชีร้าน → personal_bank_id null · รายการเดิมไม่มีบัญชี = "ยังไม่เลือกบัญชี"
#  · แท็บบัญชีธนาคาร: การ์ดบัญชีส่วนตัว · เพิ่มบัญชีใหม่ · แก้ชื่อ/ยอดตั้งต้น → personal_banks · ประวัติ ลงรายการเอง (+/−) · ลบรายการที่ลงเอง · ลิงก์ถอนจากร้าน → หน้าร้าน
#  · หน้าร้านก๋วยเตี๋ยว: ถอนออก → ช่อง "เงินที่ถอนไปที่" → cash_counts.bank_out_to
#  · หน้าเกด: ถอนออก → ช่องเลือก → บันทึกตอนปิดยอด (ทดสอบแค่ช่องโชว์และตัวเลือก)
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-18"
PB = [{"id": "pb1", "name": "กสิกร หนึ่ง", "is_active": True, "sort": 0, "created_at": "2026-12-20T00:00:00Z"},
      {"id": "pb2", "name": "กรุงไทย หนึ่ง", "is_active": True, "sort": 1, "created_at": "2026-12-20T00:00:01Z"},
      {"id": "pb3", "name": "ปิดแล้ว", "is_active": False, "sort": 2, "created_at": "2026-12-20T00:00:02Z"}]
seed = {"inv_items": [{"id": "i1", "name": "เส้นบะหมี่", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "transfer", "def_paid_entity": "LS", "sort_order": 1},
                      {"id": "i4", "name": "คอย่าง", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ls", "def_paid_from": "transfer", "sort_order": 4}],
        "inv_categories": [{"id": "c1", "name": "ค่าเส้น", "group_id": "g1", "sort_order": 1, "is_active": True}],
        "inv_cat_groups": [{"id": "g1", "name": "วัตถุดิบ", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
        "personal_banks": PB,
        "inv_purchases": [{"id": "p4", "purchase_date": D, "item_id": "i4", "qty": 2, "unit_price": 276, "amount": 552, "for_loc": "ls", "paid_from": "transfer", "paid_entity": None, "created_at": "2026-12-18T11:00:00Z"}]}
with sync_playwright() as p:
    # ── หน้ารายจ่าย ──
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".qct"); pg.wait_for_timeout(300)
    if not pg.locator(".qi", has_text="เส้นบะหมี่").count(): pg.click(".qct:has-text('ค่าเส้น')"); pg.wait_for_timeout(300)
    def row(name):
        r = pg.locator(".qi", has_text=name).first
        if not r.locator(".qopt").count(): r.locator(".qn").click(); pg.wait_for_timeout(200)
        return pg.locator(".qi", has_text=name).first
    acc = row("เส้นบะหมี่").locator("select[aria-label='โอนจากบัญชี']")
    opts = acc.locator("option").all_inner_texts()
    check("ตัวเลือก: 4 บัญชีร้าน + บัญชีส่วนตัว 2 บัญชี (ไม่โชว์ที่ปิด)", opts == ["บัญชีร้านลาบ", "บัญชีร้านก๋วยเตี๋ยว", "บัญชีโรงงาน", "บัญชีเกด", "บัญชีส่วนตัว · กสิกร หนึ่ง", "บัญชีส่วนตัว · กรุงไทย หนึ่ง"], opts)
    acc.select_option("ME:pb2"); pg.wait_for_timeout(200)
    r1 = row("เส้นบะหมี่"); q = r1.locator(".qm input").first; q.fill("2"); q.blur(); pg.wait_for_timeout(200)
    r1 = row("เส้นบะหมี่"); pr = r1.locator(".qm input").nth(1); pr.fill("50"); pr.blur(); pg.wait_for_timeout(700)
    x = [y for y in pg.evaluate("window.__db")["inv_purchases"] if y["item_id"] == "i1"]
    check("บันทึก โอนจากบัญชีส่วนตัว กรุงไทย → paid_entity null · personal_bank_id pb2", len(x) == 1 and (x[0]["paid_from"], x[0]["paid_entity"], x[0].get("personal_bank_id"), x[0]["amount"]) == ("transfer", None, "pb2", 100), x)
    row("เส้นบะหมี่").locator("select[aria-label='โอนจากบัญชี']").select_option("LS"); pg.wait_for_timeout(700)
    x = [y for y in pg.evaluate("window.__db")["inv_purchases"] if y["item_id"] == "i1"]
    check("เปลี่ยนเป็นบัญชีร้านลาบ → personal_bank_id null", x and x[0]["paid_entity"] == "LS" and x[0].get("personal_bank_id") is None, x)
    a4 = row("คอย่าง").locator("select[aria-label='โอนจากบัญชี']")
    check("รายการเดิม (ไม่มีบัญชี) → ยังไม่เลือกบัญชี", a4.input_value() == "ME" and "ยังไม่เลือกบัญชี" in " ".join(a4.locator("option").all_inner_texts()), a4.input_value())
    a4.select_option("ME:pb1"); pg.wait_for_timeout(700)
    p4 = next(y for y in pg.evaluate("window.__db")["inv_purchases"] if y["id"] == "p4")
    check("รายการเดิมเลือกบัญชี กสิกร → personal_bank_id pb1", p4.get("personal_bank_id") == "pb1" and p4["paid_entity"] is None, p4)
    real = [e for e in errs if "Warning:" not in e]; check("หน้ารายจ่าย ไม่มี error", not real, real[:5]); b.close()

    # ── แท็บบัญชีธนาคาร ──
    rpc = {"bank_summary": [], "pbank_summary": [
        {"id": "pb1", "name": "กสิกร หนึ่ง", "bank_name": "กสิกร", "last4": None, "note": None, "open_date": "2026-12-01", "open_balance": 10000, "sort": 0, "is_active": True,
         "sys_balance": 14448, "n_lines": 3, "rec_date": "2026-12-18", "rec_balance": 14448, "sys_at_rec": 14448},
        {"id": "pb3", "name": "ปิดแล้ว", "bank_name": None, "last4": None, "note": None, "open_date": None, "open_balance": None, "sort": 2, "is_active": False,
         "sys_balance": None, "n_lines": 0, "rec_date": None, "rec_balance": None, "sys_at_rec": None}],
      "pbank_lines": [
        {"line_id": "p4", "entry_date": "2026-12-18", "description": "ซื้อ คอย่าง 2 กก.", "src_kind": "purchase", "source_id": "p4", "entity": None, "amt": -552, "created_at": "2026-12-18T11:00:00Z"},
        {"line_id": "cc1", "entry_date": "2026-12-15", "description": "ถอนเงินจากบัญชีร้าน", "src_kind": "shop", "source_id": "cc1", "entity": "NS", "amt": 5000, "created_at": "2026-12-15T20:00:00Z"},
        {"line_id": "m1", "entry_date": "2026-12-16", "description": "จ่ายบัตร", "src_kind": "manual", "source_id": "m1", "entity": None, "amt": -200, "created_at": "2026-12-16T09:00:00Z"}],
      "pbank_recorded": [{"rec_date": "2026-12-18", "balance": 14448, "src": "snap"}], "pbank_moved_before": [0]}
    seed2 = {"cash_counts": [], "bank_accounts": [], "bank_snapshots": [], "personal_banks": [dict(x) for x in PB], "personal_bank_moves": [{"id": "m1", "bank_id": "pb1", "move_date": "2026-12-16", "amount": -200, "note": "จ่ายบัตร"}], "personal_bank_snaps": []}
    b, pg, errs = open_page(p, seed2, rpc, "/wh/index.html?tab=bank&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".bkcard"); pg.wait_for_timeout(300)
    c1 = pg.locator(".bkcard[data-code='P:pb1']"); c3 = pg.locator(".bkcard[data-code='P:pb3']")
    check("การ์ดบัญชีส่วนตัว กสิกร หนึ่ง ยอดตามระบบ 14,448", c1.count() == 1 and "บัญชีส่วนตัว · กสิกร หนึ่ง" in c1.inner_text() and c1.locator(".bk-sys").inner_text() == "14,448.00", c1.inner_text() if c1.count() else "")
    check("ยอดที่จดตรง ✓", c1.locator(".bk-ok").count() == 1)
    check("บัญชีที่ปิดแล้ว ยังโชว์ + ป้าย", c3.count() == 1 and "ปิดแล้ว" in c3.inner_text())
    # เพิ่มบัญชีใหม่
    pg.click("#pb-add"); pg.fill("#pb-name", "ออมสิน หนึ่ง"); pg.click("#pb-save"); pg.wait_for_timeout(400)
    names = [x["name"] for x in pg.evaluate("window.__db")["personal_banks"]]
    check("เพิ่มบัญชีส่วนตัว → personal_banks", "ออมสิน หนึ่ง" in names, names)
    # แก้ข้อมูล: ชื่อ + ยอดตั้งต้น
    c3.locator("button:has-text('แก้ข้อมูลบัญชี')").click(); pg.wait_for_timeout(200)
    ed = c3.locator(".bkedit"); ed.locator("input").first.fill("ไทยพาณิชย์ หนึ่ง"); ed.locator("input.num").fill("2500")
    ed.locator("input[type=checkbox]").uncheck(); ed.locator("button:has-text('บันทึก')").click(); pg.wait_for_timeout(400)
    r3 = next(x for x in pg.evaluate("window.__db")["personal_banks"] if x["id"] == "pb3")
    check("แก้ชื่อ/ยอดตั้งต้น 1 ธ.ค./เปิดบัญชีคืน", (r3["name"], r3.get("open_date"), r3.get("open_balance"), r3.get("is_active")) == ("ไทยพาณิชย์ หนึ่ง", "2026-12-01", 2500, True), r3)
    # ประวัติ
    pg.locator(".bkcard[data-code='P:pb1'] button:has-text('ดูประวัติ')").click(); pg.wait_for_selector(".bkhist .bktable")
    h = pg.locator(".bkhist")
    check("หัวประวัติ บัญชีส่วนตัว · กสิกร หนึ่ง", "บัญชีส่วนตัว · กสิกร หนึ่ง" in h.locator("h2").inner_text(), h.locator("h2").inner_text())
    check("มีช่องลงรายการเอง + ช่องจดยอด", h.locator(".bkmv").count() == 1 and h.locator(".bksnap").count() == 1)
    href = lambda t: h.locator("tr.bkrow", has_text=t).locator("a.link").get_attribute("href")
    check("ลิงก์ซื้อ → หน้ารายจ่าย find", "wh/?tab=buy&find=p4" in (href("คอย่าง") or ""), href("คอย่าง"))
    check("ลิงก์ถอนจากร้าน → หน้าก๋วยเตี๋ยว", (href("ถอนเงินจากบัญชีร้าน") or "").endswith("ns/?d=2026-12-15"), href("ถอนเงินจากบัญชีร้าน"))
    check("ถอนจากร้าน บอกชื่อร้าน", "ร้านก๋วยเตี๋ยว" in h.locator("tr.bkrow", has_text="ถอนเงินจากบัญชีร้าน").inner_text())
    check("รายการลงเองมีปุ่มลบ", h.locator("tr.bkrow", has_text="จ่ายบัตร").locator("button:has-text('ลบ')").count() == 1)
    mv = h.locator(".bkmv"); mv.locator("button:has-text('เงินออก')").click(); mv.locator("input.num").fill("300"); mv.locator("input").last.fill("ถอนเงินสด")
    mv.locator("button:has-text('ลงรายการ')").click(); pg.wait_for_timeout(400)
    mvs = [x for x in pg.evaluate("window.__db")["personal_bank_moves"] if x.get("note") == "ถอนเงินสด"]
    check("ลงรายการเงินออก 300 → amount −300", len(mvs) == 1 and mvs[0]["amount"] == -300 and mvs[0]["bank_id"] == "pb1" and mvs[0]["move_date"] == D, mvs)
    mv.locator("button:has-text('เงินเข้า')").click(); mv.locator("input.num").fill("1000"); mv.locator("input").last.fill("เงินเข้า")
    mv.locator("button:has-text('ลงรายการ')").click(); pg.wait_for_timeout(400)
    check("ลงรายการเงินเข้า 1000 → +1000", any(x["amount"] == 1000 for x in pg.evaluate("window.__db")["personal_bank_moves"]))
    h.locator("tr.bkrow", has_text="จ่ายบัตร").locator("button:has-text('ลบ')").click(); pg.wait_for_timeout(400)
    check("ลบรายการที่ลงเอง", not any(x["id"] == "m1" for x in pg.evaluate("window.__db")["personal_bank_moves"]))
    snap = h.locator(".bksnap"); snap.locator("input.num").fill("14000"); snap.locator("button:has-text('บันทึกยอด')").click(); pg.wait_for_timeout(400)
    sn = pg.evaluate("window.__db")["personal_bank_snaps"]
    check("จดยอดบัญชีส่วนตัว → personal_bank_snaps", len(sn) == 1 and sn[0]["bank_id"] == "pb1" and sn[0]["balance"] == 14000, sn)
    real = [e for e in errs if "Warning:" not in e]; check("แท็บบัญชีธนาคาร ไม่มี error", not real, real[:5]); b.close()

    # ── หน้าร้านลาบ: ถอนออก → เลือกบัญชีส่วนตัว (หน้าเดียวกับก๋วยเตี๋ยว) ──
    def fill(pg, sel, v):
        el = pg.locator(sel); el.click(); el.fill(v); pg.locator("body").click(position={"x": 5, "y": 5}); pg.wait_for_timeout(250)
    lseed = {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [], "journal_entries": [],
             "cash_counts": [{"id": "c0", "entity": "LS", "count_date": "2026-12-17", "bank_close": 10000, "counted_cash": 1000}, {"id": "cD", "entity": "LS", "count_date": D, "bank_out": 1}], "daily_sales": [], "daily_purchases": [],
             "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}], "personal_banks": [dict(x) for x in PB]}
    b, pg, errs = open_page(p, lseed, {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(600)
    fill(pg, "#bank-out", "2000"); pg.wait_for_timeout(300)
    sel = pg.locator("#bank-out-to")
    opts = sel.locator("option").all_inner_texts() if sel.count() else []
    check("ร้าน: ถอนแล้วมีช่อง เงินสด + บัญชีส่วนตัว 2 บัญชี", opts == ["เงินสด (เข้ากองกลาง)", "บัญชีส่วนตัว · กสิกร หนึ่ง", "บัญชีส่วนตัว · กรุงไทย หนึ่ง"], opts)
    if sel.count(): sel.select_option("pb2")
    pg.wait_for_timeout(2800)
    cc = [c for c in pg.evaluate("window.__db")["cash_counts"] if c["entity"] == "LS" and c["count_date"] == D]
    check("ร้าน: บันทึก bank_out 2000 · bank_out_to pb2", cc and cc[0].get("bank_out") == 2000 and cc[0].get("bank_out_to") == "pb2", cc)
    if sel.count(): sel.select_option(""); pg.wait_for_timeout(2800)
    cc = [c for c in pg.evaluate("window.__db")["cash_counts"] if c["entity"] == "LS" and c["count_date"] == D]
    check("ร้าน: เลือกเงินสด → bank_out_to null", cc and cc[0].get("bank_out_to") is None, cc)
    real = [e for e in errs if "Warning:" not in e]; check("ร้าน ไม่มี error", not real, real[:5]); b.close()

    # ── เกด: ถอนออก → เลือกบัญชีส่วนตัว บันทึกตอนปิดยอด ──
    def it(i, n, cat, unit, prod=False): return {"id": i, "name": n, "category": cat, "unit": unit, "is_produced": prod, "is_active": True, "tier": 1, "sort_order": 1, "ft_product_id": None, "carries_over": True}
    gseed = {"inv_items": [it("s1", "ลูกชิ้นเนื้อปิ้ง", "ลูกชิ้นปิ้ง", "ไม้", True)],
             "inv_sale_items": [{"id": "si1", "entity": "GBK", "item_id": "s1", "price": 10, "var_cost": 0, "is_active": True, "sort_order": 1}],
             "inv_moves": [{"id": "m1", "move_date": D, "kind": "draw", "item_id": "s1", "qty": 100, "from_loc": "factory", "to_loc": "gbk", "created_at": D + "T01:00:00Z"}],
             "inv_counts": [], "daily_sales": [], "cash_counts": [{"id": "g0", "entity": "GBK", "count_date": "2026-12-17", "bank_close": 1000, "is_closed": True}, {"id": "gD", "entity": "GBK", "count_date": D, "opening_cash": 0, "bank_out": 1, "is_closed": False}],   # 22 ธ.ค. (DB 61): ช่องถอนออกโชว์เฉพาะวันที่เคยกรอกไว้แล้ว
             "items": [], "daily_purchases": [], "profiles": [], "ft_sales": [], "ft_products": [], "inv_purchases": [], "journal_lines": [], "journal_entries": [],
             "employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "personal_banks": [dict(x) for x in PB]}
    b, pg, errs = open_page(p, gseed, {}, "/gb/index.html?d=" + D + "&ent=GBK", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.wait_for_selector("text=บันทึกการย้ายของ"); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="ขาย", exact=True).first.click(); pg.wait_for_selector("#bank-card"); pg.wait_for_timeout(300)
    card = pg.locator("#bank-card")
    card.locator("tr", has_text="ยอดธนาคารปลายงวด").locator("input").fill("1500"); card.locator("tr", has_text="ถอนเงินธนาคารออก").locator("input").fill("200"); pg.wait_for_timeout(200)
    check("เกด: ถอนแล้วมีช่องเลือก", pg.locator("#bank-out-to option").count() == 3, pg.locator("#bank-out-to option").all_inner_texts())
    pg.locator("#bank-out-to").select_option("pb1"); pg.wait_for_timeout(200)
    kv = pg.locator(".card", has_text="รับเงิน และปิดลิ้นชัก")
    cnt = kv.locator("tr", has_text="เงินสดที่นับได้").locator("input"); cnt.fill("0"); cnt.blur(); pg.wait_for_timeout(1500)
    cc = [c for c in pg.evaluate("window.__db")["cash_counts"] if c["entity"] == "GBK" and c["count_date"] == D]
    check("เกด ปิดยอด → bank_out 200 · bank_out_to pb1", cc and cc[0].get("bank_out") == 200 and cc[0].get("bank_out_to") == "pb1" and cc[0].get("is_closed"), cc)
    real = [e for e in errs if "Warning:" not in e]; check("เกด ไม่มี error", not real, real[:5]); b.close()
print("FAILS:", fails) if fails else print("ALL PASS")
if fails: raise SystemExit(1)
