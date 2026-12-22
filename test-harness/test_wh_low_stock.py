# ทดสอบ (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): เตือนของใกล้หมด (inv_items.min_qty) + ปุ่มดูรหัสผ่าน
#   ว่าง = ไม่เตือน · 0 = เตือนเมื่อหมด · เท่าขั้นต่ำพอดี = ยังไม่เตือน · ไม่เคยมีสต๊อก = นับเป็น 0 · เลิกใช้แล้ว = ไม่เตือน
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-22"
def it(i, n, u, mn, **k): return {"id": i, "name": n, "unit": u, "category": "ค่าเครื่องปรุง/ของแห้ง", "is_active": True, "tier": 1, "def_for_loc": "main", "sort_order": 1, "min_qty": mn, **k}
items = [it("a", "น้ำดื่ม", "ขวด", 500), it("b", "ชูรส", "ถุง", 48), it("c", "น้ำปลา", "ขวด", None), it("d", "เกลือ", "ถุง", 0),
         it("e", "พริกป่น", "ถุง", 3, def_for_loc="ls"), it("f", "ของเลิกใช้", "ถุง", 9, is_active=False)]
seed = {"inv_items": items, "inv_categories": [], "inv_cat_groups": [], "stores": [], "inv_makes": [], "inv_moves": []}
S = lambda i, q: {"item_id": i, "qty": q, "value": q * 5, "avg_cost": 5}
rpc = {"inv_main_stock": [S("a", 468), S("b", 48), S("c", 1), S("d", 0)], "inv_loc_stock": [], "inv_last_prices": [], "wh_vat_status": [], "wh_overview": [], "wh_overview_ic": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".lowbar"); bar = pg.locator(".lowbar"); card = pg.locator("#wh-stock-card")
    t = bar.inner_text()
    check("แถบเตือน 3 รายการ (น้ำดื่ม เกลือ พริกป่น)", "3 รายการ" in t and all(x in t for x in ["น้ำดื่ม", "เกลือ", "พริกป่น"]), t)
    check("ไม่เตือน: เท่าขั้นต่ำพอดี / ไม่ตั้ง / เลิกใช้", not any(x in t for x in ["ชูรส", "น้ำปลา", "ของเลิกใช้"]), t)
    check("ปกติไม่แสดงของที่หมด", card.locator(".qi").count() == 3, card.locator(".qi").count())
    bar.locator("button").click(); pg.wait_for_timeout(700)
    names = card.locator(".qi .qn b").all_inner_texts()
    check("ดูเฉพาะใกล้หมด (รวมที่หมดแล้ว/ไม่เคยมีสต๊อก)", sorted(names) == sorted(["น้ำดื่ม", "เกลือ", "พริกป่น"]), names)
    pg.screenshot(path="/tmp/th/low_filter.png")
    card.locator(".qn", has_text="น้ำดื่ม").click(); pg.wait_for_timeout(200)
    inp = card.locator(".stmin input"); check("ช่องขั้นต่ำเดิม 500", inp.input_value() == "500", inp.input_value())
    pg.screenshot(path="/tmp/th/low_open.png")
    inp.fill("100"); card.locator(".stmin button").click(); pg.wait_for_timeout(500)
    u = [x for x in pg.evaluate("window.__log") if x["op"] == "update" and x["table"] == "inv_items"]
    check("บันทึก min_qty = 100", u and u[-1]["patch"].get("min_qty") == 100 and u[-1]["ids"] == ["a"], u)
    check("เหลือเตือน 2 รายการ", "2 รายการ" in bar.inner_text(), bar.inner_text())
    card.locator("button", has_text="ดูทั้งหมด").click(); pg.wait_for_timeout(200)
    if not card.locator(".stmin input").count(): card.locator(".qn", has_text="น้ำดื่ม").click()
    card.locator(".stmin input").fill(""); card.locator(".stmin button").click(); pg.wait_for_timeout(500)
    u = [x for x in pg.evaluate("window.__log") if x["op"] == "update" and x["table"] == "inv_items"]
    check("ลบตัวเลข = เลิกเตือน (null)", u[-1]["patch"].get("min_qty", 1) is None, u[-1])
    pg.locator("nav.tabs button", has_text="ภาพรวม").click(); pg.wait_for_timeout(400)
    st = pg.locator(".stat", has_text="ของใกล้หมด")
    check("ภาพรวม: การ์ดของใกล้หมด 2 รายการ", st.count() == 1 and "2 รายการ" in st.inner_text())
    st.locator("button").click(); pg.wait_for_timeout(300)
    check("กดจากภาพรวม → แท็บสต๊อก", pg.locator("#wh-stock-card").count() == 1)
    pg.locator("nav.tabs button", has_text="สินค้า").click(); pg.wait_for_timeout(300)
    pg.get_by_label("เตือนเมื่อเหลือต่ำกว่า น้ำปลา").fill("2.5"); pg.locator("button", has_text="บันทึก 1 รายการ").click(); pg.wait_for_timeout(500)
    u = [x for x in pg.evaluate("window.__log") if x["op"] == "update" and x["table"] == "inv_items"]
    check("ตั้งจากแท็บสินค้า 2.5", str(u[-1]["patch"].get("min_qty")) == "2.5" and u[-1]["ids"] == ["c"], u[-1])
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5]); b.close()
    # ปุ่มดูรหัสผ่าน — ใช้ไฟล์จริงที่ build แล้ว (ยังไม่ล็อกอิน)
    for nm, url in [("wh", "/wh/index.html"), ("gb", "/gb/index.html"), ("laab", "/index.html"), ("ns", "/ns/index.html")]:
        s, port = serve(); b = p.chromium.launch(); pg = b.new_page(viewport={"width": 390, "height": 560})
        pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1") else r.abort())
        pg.goto("http://127.0.0.1:%d%s" % (port, url)); pw = pg.locator('input[autocomplete="current-password"]'); pw.wait_for(timeout=8000)
        pw.fill("abc123"); t0 = pw.get_attribute("type"); pg.get_by_label("แสดงรหัสผ่าน").click(); t1 = pw.get_attribute("type")
        pg.screenshot(path=f"/tmp/th/login_{nm}.png"); pg.get_by_label("ซ่อนรหัสผ่าน").click(); t2 = pw.get_attribute("type")
        check(f"ปุ่มดูรหัสผ่าน {nm}", (t0, t1, t2) == ("password", "text", "password") and pw.input_value() == "abc123", (t0, t1, t2)); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
