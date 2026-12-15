# ทดสอบ (15 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): นับของเหลือที่ร้านลาบ/ร้านก๋วยเตี๋ยว
#  · หน้าร้านลาบ/ก๋วยเตี๋ยว การ์ด "นับของเหลือ" (นับทุกวัน) ยกมา + รับเข้า = ควรเหลือ → นับได้ → ใช้ไป · บันทึก = rpc shop_count_save
#  · วันล็อกแก้ไม่ได้ · หน้าคลังกลาง เมนูสินค้า ช่อง "นับที่ร้าน" · หน้าสต๊อก ร้านลาบ การ์ด "นับสิ้นเดือน"
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-15"
def r(i, n, cat, mode, seen=True, pd=None, pq=None, recv=0, qty=None, uc=10):
    return {"item_id": i, "name": n, "unit": "ขวด", "category": cat, "mode": mode, "seen": seen, "prev_date": pd, "prev_qty": pq, "recv": recv, "qty": qty, "unit_cost": uc}
ROWS = [r("b1", "ช้าง", "ค่าเครื่องดื่ม(มีแอลกอฮอล์)", "daily", pd="2026-12-14", pq=10, recv=24, uc=51.58),
        r("b2", "โค้ก", "ค่าเครื่องดื่ม(ไม่มีแอลกอฮอล์)", "daily", recv=12, uc=8.8),
        r("b3", "สิงห์", "ค่าเครื่องดื่ม(มีแอลกอฮอล์)", "daily", seen=False),
        r("m1", "ถุงร้อน", "ค่าบรรจุภัณฑ์", "monthly", recv=5)]
rpc = {"shop_count_rows": ROWS}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def saves(pg): return [l for l in pg.evaluate("window.__log") if l["op"] == "rpc" and l["name"] == "shop_count_save"]
def card(pg): return pg.locator(".shc").first
def row(pg, n): return card(pg).locator("tr", has_text=n).first
base = {"employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "payroll_months": [], "journal_entries": [], "journal_lines": [],
        "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}, {"entity": "NS", "grab_commission_pct": 30}]}
with sync_playwright() as p:
    # ── ร้านลาบ ──
    b, pg, errs = open_page(p, {**base, "cash_counts": []}, rpc, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector(".shc table", timeout=15000); pg.wait_for_timeout(400)
    t = card(pg).inner_text()
    check("การ์ดนับของเหลือ อยู่ก่อนปิดร้าน-นับเงิน", "นับของเหลือ" in t and pg.locator(".shc").count() == 1)
    names = card(pg).locator("td.nm").all_inner_texts()
    check("แสดงเฉพาะของนับทุกวันที่ร้านเคยมี (ช้าง โค้ก · ไม่มีสิงห์ ถุงร้อน)", len(names) == 2 and any("ช้าง" in x for x in names) and any("โค้ก" in x for x in names), names)
    check("ช้าง: ยกมา 10 + รับ 24 = ควรเหลือ 34", [x.strip() for x in row(pg, "ช้าง").locator("td").all_inner_texts()][2:4] == ["24", "34"], row(pg, "ช้าง").inner_text())
    row(pg, "ช้าง").locator("input").fill("30"); pg.wait_for_timeout(100)
    check("ช้าง นับ 30 → ขายไป 4", row(pg, "ช้าง").locator("td").nth(5).inner_text().strip() == "4")
    row(pg, "โค้ก").locator("input").fill("12"); pg.wait_for_timeout(100)
    check("โค้ก ยังไม่เคยนับ → ตั้งต้น", "ตั้งต้น" in row(pg, "โค้ก").inner_text())
    check("มูลค่าของเหลือ 30×51.58 + 12×8.8 = 1,653.00", "1,653.00" in card(pg).inner_text(), card(pg).inner_text()[-300:])
    card(pg).locator("button", has_text="บันทึกยอดนับ").click(); pg.wait_for_timeout(500)
    s = saves(pg)
    check("บันทึก → shop_count_save(ls, วันนี้, 2 รายการ)", len(s) == 1 and s[0]["args"]["p_loc"] == "ls" and s[0]["args"]["p_date"] == D
          and sorted((x["item_id"], x["qty"]) for x in s[0]["args"]["p_rows"]) == [("b1", 30), ("b2", 12)], s)
    card(pg).locator("label", has_text="ยังไม่เคยมี").locator("input").check(); pg.wait_for_timeout(100)
    check("ติ๊กแสดงทั้งหมด → เห็นสิงห์", row(pg, "สิงห์").count() == 1)
    real = [e for e in errs if "Warning:" not in e]; check("ร้านลาบไม่มี error", not real, real[:5]); b.close()
    # ── ร้านลาบ วันล็อก ──
    b, pg, errs = open_page(p, {**base, "cash_counts": [{"id": "c1", "entity": "LS", "count_date": D, "opening_cash": 0, "counted_cash": 500, "is_locked": True}]}, rpc,
                            "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector(".shc table", timeout=15000); pg.wait_for_timeout(400)
    check("วันล็อก: ช่องนับกรอกไม่ได้ + ข้อความ", row(pg, "ช้าง").locator("input").is_disabled() and "ล็อกแล้ว" in card(pg).inner_text())
    b.close()
    # ── ร้านก๋วยเตี๋ยว ──
    b, pg, errs = open_page(p, {**base, "cash_counts": []}, rpc, "/test-harness/ns.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector(".shc table", timeout=15000); pg.wait_for_timeout(400)
    row(pg, "โค้ก").locator("input").fill("7"); card(pg).locator("button", has_text="บันทึกยอดนับ").click(); pg.wait_for_timeout(500)
    s = saves(pg)
    check("ร้านก๋วยเตี๋ยว บันทึก loc ns", len(s) == 1 and s[0]["args"]["p_loc"] == "ns" and s[0]["args"]["p_rows"] == [{"item_id": "b2", "qty": 7}], s)
    real = [e for e in errs if "Warning:" not in e]; check("ร้านก๋วยเตี๋ยวไม่มี error", not real, real[:5]); b.close()
    # ── คลังกลาง ──
    def item(i, n, cat, sc="none"): return {"id": i, "name": n, "category": cat, "unit": "ขวด", "is_active": True, "tier": 1, "def_for_loc": "ls", "def_paid_from": "pool", "sort_order": 1, "shop_count": sc}
    seed = {"inv_items": [item("b1", "ช้าง", "ค่าเครื่องดื่ม(มีแอลกอฮอล์)", "daily"), item("m1", "ถุงร้อน", "ค่าบรรจุภัณฑ์", "monthly"), item("v1", "ผักชี", "ค่าผัก")],
            "inv_categories": [{"id": f"c{n}", "name": c, "group_id": "g1", "sort_order": n, "is_active": True} for n, c in enumerate(["ค่าเครื่องดื่ม(มีแอลกอฮอล์)", "ค่าบรรจุภัณฑ์", "ค่าผัก"])],
            "inv_cat_groups": [{"id": "g1", "name": "ทั่วไป", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [], "inv_purchases": []}
    b, pg, errs = open_page(p, seed, {**rpc, "inv_loc_stock": [{"item_id": "m1", "location": "ls", "qty": 40}]}, "/wh/index.html?tab=items&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("select[aria-label='นับที่ร้าน ผักชี']", timeout=15000)
    check("เมนูสินค้า: ช่องนับที่ร้าน ค่าตามฐานข้อมูล", [pg.locator(f"select[aria-label='นับที่ร้าน {n}']").input_value() for n in ["ช้าง", "ถุงร้อน", "ผักชี"]] == ["daily", "monthly", "none"])
    pg.locator("select[aria-label='นับที่ร้าน ผักชี']").select_option("monthly")
    pg.locator("button", has_text="บันทึก 1 รายการ").click(); pg.wait_for_timeout(500)
    ups = [l for l in pg.evaluate("window.__log") if l["op"] == "update" and l["table"] == "inv_items"]
    check("บันทึก shop_count = monthly", len(ups) == 1 and ups[0]["patch"].get("shop_count") == "monthly" and ups[0]["ids"] == ["v1"], ups)
    pg.evaluate("localStorage.setItem('wh-biz','ls')")
    pg.goto(pg.url.replace("tab=items", "tab=stock")); pg.wait_for_selector(".shc", timeout=15000); pg.wait_for_timeout(400)
    body = pg.inner_text("body")
    check("สต๊อก ร้านลาบ: คงเหลือถุงร้อน 40 (ไม่มีข้อความยังไม่ได้นับ)", "สต๊อกที่ร้านลาบ" in body and "ยังไม่ได้นับของเหลือ" not in body and "40" in body)
    t = card(pg).inner_text()
    check("การ์ดนับสิ้นเดือน: มีแต่ถุงร้อน (ของสิ้นเดือน) + เตือนยังไม่ใช่สิ้นเดือน", "นับสิ้นเดือน" in t and "ถุงร้อน" in t and "ช้าง" not in t and "ยังไม่ใช่วันสิ้นเดือน" in t, t[:300])
    row(pg, "ถุงร้อน").locator("input").fill("3"); card(pg).locator("button", has_text="บันทึกยอดนับ").click(); pg.wait_for_timeout(500)
    s = saves(pg)
    check("นับสิ้นเดือน บันทึก ls ถุงร้อน 3", len(s) == 1 and s[0]["args"]["p_loc"] == "ls" and s[0]["args"]["p_rows"] == [{"item_id": "m1", "qty": 3}], s)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300); pg.screenshot(path="/tmp/th/shop_count_phone.png", full_page=True)
    real = [e for e in errs if "Warning:" not in e]; check("คลังกลางไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
