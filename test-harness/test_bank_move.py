# ทดสอบ (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:45 · DB 61): ปุ่ม "+ ลงรายการ" แท็บบัญชีธนาคาร + ช่องหน้าร้านดูอย่างเดียว
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-31"
def acc(c, bal, od="2026-12-01"): return {"code": c, "name": c, "bank_name": None, "last4": None, "note": None, "open_date": od if bal is not None else None, "open_balance": 1 if bal is not None else None, "sys_balance": bal, "n_lines": 0, "rec_date": None, "rec_balance": None, "sys_at_rec": None}
pb = {"id": "pb1", "name": "กสิกร หนึ่ง", "sort": 0, "is_active": True, "bank_name": None, "last4": None, "note": None, "open_date": None, "open_balance": None, "sys_balance": None, "n_lines": 0, "rec_date": None, "rec_balance": None, "sys_at_rec": None}
rpc = {"bank_summary": [acc("1020-NS", 250000), acc("1021-NS", 48000), acc("1020-LS", None)], "pbank_summary": [pb], "bank_recv_info": [{"sales": 30000, "got": 0, "due": 202638.9}], "bank_moved_before": [0], "bank_recorded": [],
       "bank_ledger": [{"line_id": "l1", "entry_id": "e1", "entry_date": D, "voucher_no": "BM-261231-aa", "description": "ถอนเงินธนาคารออก — เข้ากองกลาง", "source_type": "bank_move", "source_id": "bm1", "entity": "NS", "amt": -500, "created_at": D + "T10:00:00Z", "src_kind": "bankmove"}]}
seed = {"cash_counts": [], "bank_accounts": [], "bank_snapshots": [], "bank_moves": [{"id": "bm1", "code": "1020-NS", "to_code": None, "move_date": D, "kind": "out", "amount": 500, "note": "เก่า", "sales_from": None, "sales_to": None}]}
calls = lambda pg, n: [l["args"] for l in pg.evaluate("window.__log") if l["op"] == "rpc" and l["name"] == n]
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=bank&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".bkcard"); pg.wait_for_timeout(400)
    btn = lambda c: pg.locator(f".bkcard[data-code='{c}'] .bk-move")
    form = pg.locator(".bkmove")
    check("เริ่มต้น การ์ดซ่อน", form.count() == 0 and btn("1020-NS").inner_text() == "+ ลงรายการ")
    btn("1020-NS").click(); pg.wait_for_timeout(400)
    check("กด → เปิด ปุ่มเป็น ซ่อน", form.count() == 1 and btn("1020-NS").inner_text() == "ซ่อน")
    btn("1020-NS").click(); pg.wait_for_timeout(200); check("กดซ้ำ → ซ่อน", form.count() == 0)
    btn("1020-NS").click(); pg.wait_for_timeout(400)
    form.locator(".bm-left input").fill("20000"); pg.wait_for_timeout(200)
    check("เหลือไว้ 20,000 → ถอน 230,000", "230,000.00" in form.locator(".bmres").inner_text() and form.locator(".bm-amt input").input_value() == "230000", form.inner_text())
    pg.screenshot(path="/tmp/th/move1.png", full_page=True)
    form.locator(".bm-save").click(); pg.wait_for_timeout(600)
    c = calls(pg, "bank_move_save")
    check("บันทึกถอนออก", len(c) == 1 and c[0]["p_code"] == "1020-NS" and c[0]["p_kind"] == "out" and c[0]["p_amount"] == 230000 and c[0]["p_date"] == D and c[0]["p_pbank"] is None, c)
    check("บันทึกแล้วการ์ดซ่อนเอง", form.count() == 0)
    # เหลือไว้มากกว่าที่มี = ไม่ให้บันทึก
    btn("1020-NS").click(); pg.wait_for_timeout(400); form.locator(".bm-left input").fill("300000"); form.locator(".bm-save").click(); pg.wait_for_timeout(300)
    check("เหลือไว้มากกว่าที่มี → ไม่บันทึก", form.locator(".bm-err").count() == 1 and len(calls(pg, "bank_move_save")) == 1)
    # ถอนเข้าบัญชีส่วนตัว
    form.locator(".bm-amt input").fill("1000"); form.locator(".bm-pb").select_option("P:pb1"); form.locator(".bm-save").click(); pg.wait_for_timeout(500)
    check("ถอนเข้าบัญชีส่วนตัว → p_pbank", calls(pg, "bank_move_save")[-1]["p_pbank"] == "pb1", calls(pg, "bank_move_save")[-1])
    # โอนต่างร้าน เตือนหนี้
    btn("1020-NS").click(); pg.wait_for_timeout(400); form.get_by_role("button", name="โอนไปบัญชีอื่น").click()
    form.locator(".bm-to").select_option("1020-LS"); pg.wait_for_timeout(200)
    check("ต่างร้าน → บอกว่าตั้งหนี้", "ตั้งหนี้" in form.inner_text(), form.inner_text())
    # เปิดบัญชีอื่น = การ์ดเดิมปิด
    btn("1021-NS").click(); pg.wait_for_timeout(500)
    check("เปิดทีละบัญชี", form.count() == 1 and form.get_attribute("data-code") == "1021-NS")
    form.locator(".bmg").first.locator("input.num").fill("29500"); form.locator(".bm-from input").fill("2026-12-28"); form.locator(".bm-until input").fill("2026-12-30"); pg.wait_for_timeout(400)
    check("Grab ขาด 500 · ค้างรับทั้งหมด", "ขาด 500.00" in form.locator(".bmres").inner_text() and "202,638.90" in form.inner_text(), form.inner_text())
    pg.screenshot(path="/tmp/th/move2.png", full_page=True)
    form.locator(".bm-save").click(); pg.wait_for_timeout(500); c = calls(pg, "bank_move_save")[-1]
    check("บันทึก Grab", c["p_kind"] == "recv" and c["p_amount"] == 29500 and c["p_from"] == "2026-12-28" and c["p_to"] == "2026-12-30", c)
    # รายการเดือนนี้ + ลบ
    btn("1020-NS").click(); pg.wait_for_timeout(500)
    check("รายการที่ลงไว้เดือนนี้", "เก่า" in form.locator(".bmlist").inner_text(), form.inner_text())
    form.locator(".bmlist button").first.click(); pg.wait_for_timeout(500)
    check("ลบ → bank_move_delete", calls(pg, "bank_move_delete") == [{"p_id": "bm1"}] and form.count() == 1, calls(pg, "bank_move_delete"))
    pg.locator(".bkcard[data-code='1020-NS'] button:has-text('ดูประวัติ')").click(); pg.wait_for_timeout(600)
    pg.locator(".bm-del").first.click(); pg.wait_for_timeout(500)
    check("ลบจากประวัติ", len(calls(pg, "bank_move_delete")) == 2)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300)
    check("มือถือไม่ล้นจอ", pg.evaluate("document.documentElement.scrollWidth") <= 392, pg.evaluate("document.documentElement.scrollWidth"))
    form.screenshot(path="/tmp/th/move3.png")
    pg.locator(".bkcard[data-code='P:pb1'] .bk-move").click(); pg.wait_for_timeout(500)
    check("บัญชีส่วนตัว → เปิดช่องลงรายการในประวัติ", pg.locator(".bkmv").count() == 1 and form.count() == 0)
    real = [e for e in errs if "Warning:" not in e]; check("คลังกลาง ไม่มี error", not real, real[:4]); b.close()
    # หน้าร้านลาบ
    E = "2026-12-23"
    s = {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [], "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "monthly_expenses": [],
         "settings": [{"entity": "LS", "grab_commission_pct": 30}], "cash_counts": [{"id": "c0", "entity": "LS", "count_date": "2026-12-22", "bank_close": 10000}],
         "bank_moves": [{"id": "x1", "code": "1020-LS", "move_date": E, "kind": "out", "amount": 2000}, {"id": "x2", "code": "1021-LS", "move_date": E, "kind": "recv", "amount": 800}, {"id": "x3", "code": "1021-NS", "move_date": E, "kind": "recv", "amount": 99}],
         "journal_entries": [{"id": "j1", "entity": "LS", "entry_date": E, "voucher_no": "BM-1", "description": "ถอนเงินธนาคารออก — เข้ากองกลาง", "source_type": "bank_move", "source_id": "x1",
                              "journal_lines": [{"account_code": "3020-LS", "debit": 2000, "credit": 0}, {"account_code": "1020-LS", "debit": 0, "credit": 2000}]}]}
    b, pg, errs = open_page(p, s, {}, "/test-harness/laab.html?d=" + E, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-card", timeout=15000); pg.wait_for_timeout(700)
    ro = pg.locator(".bank-ro").all_inner_texts()
    check("หน้าร้าน 3 ช่องดูอย่างเดียว โชว์ถอน 2,000 · Grab 800", len(ro) == 3 and "2,000" in ro[0] and "800" in ro[1] and "—" in ro[2] and pg.locator("#bank-out, #c-grabin, #c-thaiin").count() == 0, ro)
    el = pg.locator("#bank-close"); el.click(); el.fill("9000"); pg.locator("body").click(position={"x": 5, "y": 5}); pg.wait_for_timeout(3000)
    check("ยอดโอน = 9000−10000+2000 = 1,000", "1,000" in pg.locator("#bank-card .cashsum").inner_text(), pg.locator("#bank-card").inner_text())
    check("หน้าร้านลงบัญชีใหม่ ใบ bank_move ไม่ถูกลบ", any(x["id"] == "j1" for x in pg.evaluate("window.__db")["journal_entries"]) and any(x.get("description") == "บันทึกรายได้ประจำวัน" for x in pg.evaluate("window.__db")["journal_entries"]))
    real = [e for e in errs if "Warning:" not in e]; check("หน้าร้าน ไม่มี error", not real, real[:4]); b.close()
print("ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: %s" % fails)
raise SystemExit(1 if fails else 0)
