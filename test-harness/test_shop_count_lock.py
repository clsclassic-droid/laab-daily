# ทดสอบ (16 ธ.ค. 2569 บอสหนึ่ง เลือก 2 "แก้เลย"): นับของเหลือ — แก้ยอดนับวันก่อน แล้ววันนับถัดไปที่ล็อกแล้วจะเปลี่ยนตาม
#  → เตือนก่อนบันทึก บอกวัน + สินค้า · กดยกเลิก = ไม่บันทึก · กดตกลง = บันทึก · ไม่มีวันล็อกที่โดน = ไม่ถาม
import json
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-15"
def r(i, n, pd=None, pq=None, qty=None):
    return {"item_id": i, "name": n, "unit": "ขวด", "category": "ค่าเครื่องดื่ม(มีแอลกอฮอล์)", "mode": "daily", "seen": True,
            "prev_date": pd, "prev_qty": pq, "recv": 0, "qty": qty, "unit_cost": 10}
rpc = {"shop_count_rows": [r("b1", "ช้าง", qty=10), r("b2", "โค้ก", qty=5), r("b3", "ลีโอ", qty=3)]}
base = {"employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "payroll_months": [], "journal_entries": [], "journal_lines": [],
        "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}, {"entity": "NS", "grab_commission_pct": 30}],
        "shop_counts": [
            {"location": "ls", "count_date": "2026-12-16", "item_id": "b1", "qty": 6},   # วันนับถัดไปของช้าง — ล็อก
            {"location": "ls", "count_date": "2026-12-18", "item_id": "b1", "qty": 2},   # ไม่ใช่วันถัดไป (ไม่โดน)
            {"location": "ls", "count_date": "2026-12-17", "item_id": "b2", "qty": 1},   # โค้ก — ไม่ล็อก
            {"location": "ns", "count_date": "2026-12-16", "item_id": "b3", "qty": 1},   # ร้านอื่น ไม่เกี่ยว
            {"location": "ls", "count_date": "2026-12-14", "item_id": "b3", "qty": 9}],  # วันก่อน ไม่เกี่ยว
        "cash_counts": [{"id": "c16", "entity": "LS", "count_date": "2026-12-16", "opening_cash": 0, "counted_cash": 500, "is_locked": True},
                        {"id": "c17", "entity": "LS", "count_date": "2026-12-17", "opening_cash": 0, "counted_cash": None, "is_locked": False},
                        {"id": "c18", "entity": "LS", "count_date": "2026-12-18", "opening_cash": 0, "counted_cash": 500, "is_locked": True},
                        {"id": "n16", "entity": "NS", "count_date": "2026-12-16", "opening_cash": 0, "counted_cash": 500, "is_locked": True}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def saves(pg): return [l for l in pg.evaluate("window.__log") if l["op"] == "rpc" and l["name"] == "shop_count_save"]
def card(pg): return pg.locator(".shc").first
def row(pg, n): return card(pg).locator("tr", has_text=n).first
def open_(p, answer, dlg):
    s, port = serve()
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 820, "height": 1100})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.add_init_script("window.__seed=%s;window.__rpc=%s;" % (json.dumps(base), json.dumps(rpc)))
    def on_dlg(d):
        dlg.append(d.message); d.accept() if answer[0] else d.dismiss()
    pg.on("dialog", on_dlg)
    pg.route("**/*", lambda rq: rq.continue_() if rq.request.url.startswith("http://127.0.0.1") else rq.abort())
    pg.route("**/__laab.js*", lambda rq: rq.fulfill(path="/tmp/th/laab.js", content_type="application/javascript"))
    pg.goto("http://127.0.0.1:%d/test-harness/laab.html?d=%s" % (port, D))
    pg.wait_for_selector(".shc table", timeout=15000); pg.wait_for_timeout(400)
    return b, pg, errs
with sync_playwright() as p:
    answer, dlg = [False], []
    b, pg, errs = open_(p, answer, dlg)
    row(pg, "ช้าง").locator("input").fill("12"); row(pg, "โค้ก").locator("input").fill("4")
    card(pg).locator("button", has_text="บันทึกยอดนับ").click(); pg.wait_for_timeout(600)
    m = dlg[0] if dlg else ""
    check("เตือน 1 ครั้ง บอก 16 ธ.ค. — ช้าง", len(dlg) == 1 and "16 ธ.ค." in m and "ช้าง" in m, dlg)
    check("ไม่บอก 17 ธ.ค. (ไม่ล็อก) / 18 ธ.ค. (ไม่ใช่วันถัดไป) / โค้ก", "17 ธ.ค." not in m and "18 ธ.ค." not in m and "โค้ก" not in m, m)
    check("กดยกเลิก → ไม่บันทึก + ตัวเลขที่กรอกยังอยู่", not saves(pg) and "ยังไม่ได้บันทึก" in card(pg).inner_text()
          and row(pg, "ช้าง").locator("input").input_value() == "12", saves(pg))
    answer[0] = True
    card(pg).locator("button", has_text="บันทึกยอดนับ").click(); pg.wait_for_timeout(600)
    s = saves(pg)
    check("กดตกลง → บันทึก 2 รายการ", len(dlg) == 2 and len(s) == 1 and sorted((x["item_id"], x["qty"]) for x in s[0]["args"]["p_rows"]) == [("b1", 12), ("b2", 4)], s)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (1)", not real, real[:5]); b.close()
    # แก้เฉพาะของที่วันถัดไปไม่ล็อก/ไม่มี → ไม่ถาม
    answer, dlg = [False], []
    b, pg, errs = open_(p, answer, dlg)
    row(pg, "โค้ก").locator("input").fill("3"); row(pg, "ลีโอ").locator("input").fill("2")
    card(pg).locator("button", has_text="บันทึกยอดนับ").click(); pg.wait_for_timeout(600)
    check("ไม่มีวันล็อกที่โดน → ไม่ถาม บันทึกเลย", not dlg and len(saves(pg)) == 1, (dlg, saves(pg)))
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (2)", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
