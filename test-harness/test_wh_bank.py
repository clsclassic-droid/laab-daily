# ทดสอบ แท็บ "บัญชีธนาคาร" หน้าคลังกลาง (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:54 · DB 50)
#  · มีแท็บระหว่างหนี้ระหว่างร้านกับสินค้า · การ์ดบัญชีละใบ ยอดตามระบบ/ยอดที่จด/ส่วนต่าง · ยังไม่ใส่ยอดตั้งต้น = เตือน
#  · แก้ข้อมูลบัญชี (ชื่อธนาคาร · 4 ตัวท้าย · ยอดตั้งต้น ตั้งต้นวันที่ 1 ธ.ค. · ปุ่มใช้ยอดจากการ์ดยอดโอน)
#  · ประวัติ: ยอดยกมา · คงเหลือหลังแต่ละรายการ · กรองเงินเข้า/ออก · ลิงก์แก้ไปถูกหน้า · ยอดที่จดสิ้นวัน + ส่วนต่าง
#  · บัญชี Grab/ไทยช่วยไทย จดยอดในประวัติได้ (upsert bank_snapshots) · บัญชีลูกค้าโอน ไม่มีช่องจด (แก้ที่หน้าร้าน)
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-19"
seed = {"cash_counts": [{"id": "c1", "entity": "NS", "count_date": "2026-12-18", "bank_open": 208569},
                        {"id": "c2", "entity": "NS", "count_date": "2026-12-17", "bank_open": None}],
        "bank_accounts": [{"id": "b1", "code": "1020-NS"}, {"id": "b2", "code": "1021-LS"}], "bank_snapshots": []}
rpc = {"bank_summary": [
    {"code": "1021-LS", "name": "Grab ร้านลาบ", "bank_name": None, "last4": None, "note": None, "open_date": None, "open_balance": None,
     "sys_balance": None, "n_lines": 0, "rec_date": None, "rec_balance": None, "sys_at_rec": None},
    {"code": "1020-NS", "name": "ลูกค้าโอน ก๋วยเตี๋ยว", "bank_name": "กสิกร", "last4": "1234", "note": None, "open_date": "2026-12-18", "open_balance": 208569,
     "sys_balance": 221309.80, "n_lines": 4, "rec_date": "2026-12-18", "rec_balance": 222000, "sys_at_rec": 221309.80}],
  "bank_ledger": [
    {"line_id": "l1", "entry_id": "e1", "entry_date": "2026-12-17", "voucher_no": "RJ-691217-A", "description": "บันทึกรายได้ประจำวัน", "source_type": "sales", "source_id": None, "entity": "NS", "amt": 20197, "created_at": "2026-12-17T20:00:00Z", "src_kind": None},
    {"line_id": "l2", "entry_id": "e2", "entry_date": "2026-12-18", "voucher_no": "WQ-261218-30", "description": "จ่ายแทน: ซื้อ ตับหมู 2 กก. (พี่ผึ้ง)", "source_type": "wh_pay", "source_id": "pur1", "entity": "NS", "amt": -180, "created_at": "2026-12-18T10:00:00Z", "src_kind": "purchase"},
    {"line_id": "l3", "entry_id": "e3", "entry_date": "2026-12-18", "voucher_no": "WQ-261218-99", "description": "จ่ายคืนร้านลาบ", "source_type": "wh_pay", "source_id": "icp1", "entity": "NS", "amt": -1000, "created_at": "2026-12-18T11:00:00Z", "src_kind": "icpay"},
    {"line_id": "l4", "entry_id": "e4", "entry_date": "2026-12-18", "voucher_no": "RJ-691218-A", "description": "บันทึกรายได้ประจำวัน", "source_type": "sales", "source_id": None, "entity": "NS", "amt": 14120.80, "created_at": "2026-12-18T20:00:00Z", "src_kind": None},
    {"line_id": "l5", "entry_id": "e5", "entry_date": "2026-12-18", "voucher_no": "IC-691218-X", "description": "ใบลงมือ", "source_type": "other", "source_id": None, "entity": "NS", "amt": 0.0001, "created_at": "2026-12-18T21:00:00Z", "src_kind": None}],
  "bank_recorded": [{"rec_date": "2026-12-18", "balance": 222000, "src": "card"}],
  "bank_moved_before": [0]}
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=bank&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".bkcard"); pg.wait_for_timeout(300)
    tabs = [t.strip() for t in pg.locator("nav.tabs button").all_inner_texts()]
    check("แท็บอยู่ระหว่างหนี้ระหว่างร้านกับสินค้า", tabs.index("บัญชีธนาคาร") == tabs.index("หนี้ระหว่างร้าน") + 1 and tabs[-1] == "สินค้า", tabs)
    cards = pg.locator(".bkcard")
    check("การ์ด 2 ใบ ก๋วยเตี๋ยวก่อน? (เรียงร้านลาบก่อน)", cards.count() == 2 and "ร้านลาบ · บัญชี Grab" in cards.nth(0).inner_text(), cards.all_inner_texts())
    ns = pg.locator(".bkcard[data-code='1020-NS']"); grab = pg.locator(".bkcard[data-code='1021-LS']")
    check("ชื่อการ์ด ร้านก๋วยเตี๋ยว · บัญชีลูกค้าโอน + ธนาคาร xxx-1234", "ร้านก๋วยเตี๋ยว · บัญชีลูกค้าโอน" in ns.inner_text() and "กสิกร xxx-1234" in ns.inner_text(), ns.inner_text())
    check("ยอดตามระบบ", ns.locator(".bk-sys").inner_text() == "221,309.80", ns.locator(".bk-sys").inner_text())
    check("ส่วนต่างสีแดง +690.20", "+690.20" in ns.locator(".bk-diff").inner_text(), ns.inner_text())
    check("ยังไม่ใส่ยอดตั้งต้น เตือน", grab.locator(".bk-noopen").count() == 1)
    # แก้ข้อมูลบัญชี Grab
    grab.locator("button:has-text('แก้ข้อมูลบัญชี')").click(); pg.wait_for_timeout(200)
    ed = grab.locator(".bkedit")
    check("วันที่ตั้งต้น 1 ธ.ค.", ed.locator("input[type=date]").input_value() == "2026-12-01", ed.locator("input[type=date]").input_value())
    check("Grab ไม่มีปุ่มใช้ยอดจากการ์ด", ed.locator(".bk-sug").count() == 0)
    ins = ed.locator("input")
    ins.nth(0).fill("ไทยพาณิชย์"); ins.nth(1).fill("98a7"); ed.locator("input.num").fill("5000")
    check("4 ตัวท้ายตัดตัวอักษรออก", ins.nth(1).input_value() == "987", ins.nth(1).input_value())
    ed.locator("button:has-text('บันทึก')").click(); pg.wait_for_timeout(300)
    check("3 ตัว → ไม่บันทึก (เตือน)", not next(x for x in pg.evaluate("window.__db")["bank_accounts"] if x["code"] == "1021-LS").get("last4"))
    ins.nth(1).fill("9876"); ed.locator("button:has-text('บันทึก')").click(); pg.wait_for_timeout(400)
    ba = next(x for x in pg.evaluate("window.__db")["bank_accounts"] if x["code"] == "1021-LS")
    check("บันทึก bank_accounts", ba.get("bank_name") == "ไทยพาณิชย์" and ba.get("last4") == "9876" and ba.get("open_date") == "2026-12-01" and ba.get("open_balance") == 5000, ba)
    # ปุ่มใช้ยอดจากการ์ดยอดโอน (ก๋วยเตี๋ยว)
    ns.locator("button:has-text('แก้ข้อมูลบัญชี')").click(); pg.wait_for_timeout(200)
    sug = ns.locator(".bk-sug")
    check("มีปุ่มใช้ยอดจากการ์ด 18/12 = 208,569.00", sug.count() == 1 and "208,569" in sug.inner_text(), sug.all_inner_texts())
    sug.click(); pg.wait_for_timeout(100)
    check("ปุ่มเติมวันที่ + ยอด", ns.locator(".bkedit input[type=date]").input_value() == "2026-12-18" and ns.locator(".bkedit input.num").input_value() == "208569")
    # ล้างยอดตั้งต้น → open_date null ด้วย
    ns.locator(".bkedit input.num").fill(""); ns.locator(".bkedit button:has-text('บันทึก')").click(); pg.wait_for_timeout(400)
    bn = next(x for x in pg.evaluate("window.__db")["bank_accounts"] if x["code"] == "1020-NS")
    check("ยอดตั้งต้นว่าง → วันที่ว่างด้วย", bn.get("open_date") is None and bn.get("open_balance") is None, bn)
    # ประวัติก๋วยเตี๋ยว
    pg.locator(".bkcard[data-code='1020-NS'] button:has-text('ดูประวัติ')").click(); pg.wait_for_selector(".bkhist .bktable")
    hist = pg.locator(".bkhist")
    check("บัญชีลูกค้าโอนไม่มีช่องจดยอด", hist.locator(".bksnap").count() == 0)
    check("ยอดยกมา = ยอดตั้งต้น 18/12", hist.locator(".bk-carry").inner_text() == "208,569.00", hist.locator(".bk-carry").inner_text())
    check("เงินเข้า/ออกรวม", hist.locator(".bk-tin").inner_text() == "34,317.80" and hist.locator(".bk-tout").inner_text() == "1,180.00", (hist.locator(".bk-tin").inner_text(), hist.locator(".bk-tout").inner_text()))
    rows = hist.locator("tr.bkrow")
    txt = rows.all_inner_texts()
    check("เรียงวันล่าสุดก่อน", "18/12" in txt[0] and "17/12" in txt[-1], txt)
    r17 = hist.locator("tr.bkrow", has_text="17/12")
    check("ก่อนวันตั้งต้น คงเหลือ —", "—" in r17.inner_text() and "ยอดขายเงินโอน" in r17.inner_text(), r17.inner_text())
    rsale = hist.locator("tr.bkrow", has_text="RJ-691218-A")
    check("คงเหลือหลังรายการ = 208,569 −180 −1,000 +14,120.80", "221,509.80" in rsale.inner_text(), rsale.inner_text())
    href = lambda t: hist.locator("tr.bkrow", has_text=t).locator("a.link").get_attribute("href")
    check("ลิงก์รายการซื้อ → หน้ารายจ่าย find", "wh/?tab=buy&find=pur1&d=2026-12-18" in href("ตับหมู"), href("ตับหมู"))
    check("ลิงก์จ่ายคืน → หนี้ระหว่างร้าน", "wh/?tab=ic&d=2026-12-18" in href("จ่ายคืนร้านลาบ"), href("จ่ายคืนร้านลาบ"))
    check("ลิงก์ยอดขาย → หน้าร้านก๋วยเตี๋ยว", href("RJ-691218-A").endswith("ns/?d=2026-12-18"), href("RJ-691218-A"))
    check("ใบ IC- = ลงมือ", hist.locator("tr.bkrow", has_text="IC-691218-X").locator("a.link").count() == 0)
    day = hist.locator("tr.bkday", has_text="จดยอดธนาคาร")
    check("แถวสิ้นวันจดยอด 222,000 ต่าง +490.20 + แก้ที่หน้าร้าน", "222,000.00" in day.inner_text() and "+490.20" in day.inner_text() and day.locator("a:has-text('แก้ที่หน้าร้าน')").count() == 1, day.inner_text())
    hist.locator(".seg button:has-text('เงินออก')").click(); pg.wait_for_timeout(150)
    check("กรองเงินออก 2 รายการ", hist.locator("tr.bkrow").count() == 2, hist.locator("tr.bkrow").count())
    hist.locator(".seg button:has-text('เงินเข้า')").click(); pg.wait_for_timeout(150)
    check("กรองเงินเข้า 3 รายการ", hist.locator("tr.bkrow").count() == 3, hist.locator("tr.bkrow").count())
    # เดือนก่อน: ยอดยกมาไม่มี (ยอดตั้งต้นหลังสิ้นเดือน)
    hist.locator("button[aria-label='เดือนก่อน']").click(); pg.wait_for_timeout(300)
    check("เปลี่ยนเดือน", "11/2569" in hist.locator(".bk-mon").inner_text(), hist.locator(".bk-mon").inner_text())
    lg = [x for x in pg.evaluate("window.__log") if x.get("name") == "bank_ledger"]
    check("ดึงประวัติเดือน พ.ย.", lg[-1]["args"] == {"p_code": "1020-NS", "p_from": "2026-11-01", "p_to": "2026-11-30"}, lg[-1])
    # Grab: จดยอดได้
    pg.locator(".bkcard[data-code='1021-LS'] button:has-text('ดูประวัติ')").click(); pg.wait_for_selector(".bkhist .bksnap")
    sn = pg.locator(".bksnap")
    check("ช่องจดยอด วันที่ตั้งต้น = วันที่เลือก", sn.locator("input[type=date]").input_value() == D)
    sn.locator("input.num").fill("12345.5"); sn.locator("button:has-text('บันทึกยอด')").click(); pg.wait_for_timeout(400)
    ss = pg.evaluate("window.__db")["bank_snapshots"]
    check("บันทึก bank_snapshots", len(ss) == 1 and ss[0]["code"] == "1021-LS" and ss[0]["snap_date"] == D and ss[0]["balance"] == 12345.5, ss)
    check("ไม่มี error", not errs, errs)
    b.close()
print("ผล:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน %d ข้อ" % len(fails))
if fails: raise SystemExit(1)
