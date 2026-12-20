# ทดสอบ (15 ธ.ค. 2569 บอสหนึ่ง "ข"): หน้าคลังกลาง เมนู "รายจ่าย" (เดิมซื้อของ) ปุ่มเลือกกิจการ + หน้าสต๊อกปุ่มเดียวกัน (จำในเครื่องร่วมกัน)
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-15"
def item(i, n, cat, loc): return {"id": i, "name": n, "category": cat, "unit": "ชิ้น", "is_active": True, "tier": 1, "def_for_loc": loc, "def_paid_from": "pool", "sort_order": 1}
seed = {"inv_items": [item("i1", "เบียร์ช้าง", "ค่าเหล้า เบียร์", "ns"), item("i2", "ข้าวเหนียว", "ค่าเส้น ข้าว", "ls"), item("i3", "ถุงร้อน", "ค่าบรรจุภัณฑ์", "main"), item("i4", "ไม้เสียบ", "ค่าบรรจุภัณฑ์", "gbs")],
  "inv_categories": [{"id": f"c{n}", "name": c, "group_id": "g1", "sort_order": n, "is_active": True} for n, c in enumerate(["ค่าเหล้า เบียร์", "ค่าเส้น ข้าว", "ค่าบรรจุภัณฑ์"])],
  "inv_cat_groups": [{"id": "g1", "name": "ทั่วไป", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
  "inv_purchases": [{"id": "p1", "purchase_date": D, "item_id": "i3", "qty": 10, "unit_price": 10, "amount": 100, "for_loc": "ls", "paid_from": "pool"}]}
rpc = {"inv_main_stock": [{"item_id": "i3", "qty": 50, "avg_cost": 10, "value": 500}, {"item_id": "i4", "qty": 300, "avg_cost": 1, "value": 300}],
  "inv_loc_stock": [{"item_id": "i4", "location": "gbs", "qty": 120}, {"item_id": "i3", "location": "main", "qty": 50}, {"item_id": "i4", "location": "main", "qty": 300}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def chip(pg, t): return pg.locator(".biz button", has_text=t).first
def cats(pg): return [x.strip() for x in pg.locator(".qct").all_inner_texts()]
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".biz"); pg.wait_for_timeout(300)
    body = pg.inner_text("body")
    check("แท็บชื่อ รายจ่าย (ไม่มีแท็บ ซื้อของ)", pg.get_by_role("button", name="รายจ่าย", exact=True).count() == 1 and pg.get_by_role("button", name="ซื้อของ", exact=True).count() == 0)
    check("ไม่มีหัว ซื้อของวันนี้", "ซื้อของวันนี้" not in body)
    check("ปุ่มกิจการครบ", pg.locator(".biz button").all_inner_texts() == ["ทุกกิจการ", "ร้านลาบ", "โรงลูกชิ้น", "ซัน", "เกด", "ก๋วยเตี๋ยว", "บ้าน"], pg.locator(".biz button").all_inner_texts())
    check("ปุ่ม ตามร้านที่ซื้อ (21 ธ.ค. แถบปุ่ม)", "ตามร้านที่ซื้อ" in body)
    check("ทุกกิจการ = เห็นทุกหมวด", cats(pg) == ["ค่าเหล้า เบียร์", "ค่าเส้น ข้าว", "ค่าบรรจุภัณฑ์"], cats(pg))
    chip(pg, "ร้านลาบ").click(); pg.wait_for_timeout(200)
    check("ร้านลาบ: ไม่มีหมวดเบียร์ · มีข้าวเหนียว + ถุงที่ซื้อให้ร้านลาบวันนี้", cats(pg) == ["ค่าเส้น ข้าว", "ค่าบรรจุภัณฑ์"], cats(pg))
    pg.click(".qct:has-text('ค่าบรรจุภัณฑ์')"); pg.wait_for_timeout(200)
    check("ร้านลาบ: ในหมวดบรรจุภัณฑ์ มีแค่ถุงร้อน (ไม่มีไม้เสียบของซัน)", pg.locator(".qi").count() == 1 and "ถุงร้อน" in pg.locator(".qi").first.inner_text())
    check("ยอดหมวดของร้านลาบ 100", "100.00" in pg.locator(".qc", has_text="ค่าบรรจุภัณฑ์").locator(".qsum").inner_text())
    chip(pg, "ซัน").click(); pg.wait_for_timeout(200)
    check("ซัน: บรรจุภัณฑ์ยอด — (ถุงซื้อให้ร้านลาบ ไม่นับ)", pg.locator(".qc", has_text="ค่าบรรจุภัณฑ์").locator(".qsum").inner_text().strip() == "—")
    chip(pg, "ร้านลาบ").click(); pg.wait_for_timeout(200)
    pg.fill(".qtools input", "เบียร์"); pg.wait_for_timeout(300)
    row = pg.locator(".qi", has_text="เบียร์ช้าง")
    check("ค้นหา = หาทุกรายการ (เจอเบียร์แม้เลือกร้านลาบ)", row.count() == 1)
    q = row.locator("input.qx").nth(0); q.fill("2"); pr = row.locator("input.qx").nth(1); pr.fill("50"); pr.blur(); pg.wait_for_timeout(600)
    ins = [l for l in pg.evaluate("window.__log") if l["op"] == "insert" and l["table"] == "inv_purchases"]
    check("ลงเบียร์ตอนเลือกร้านลาบ → คชจ.ของ ร้านลาบ", bool(ins) and ins[0]["rows"][0]["for_loc"] == "ls" and ins[0]["rows"][0]["amount"] == 100, ins)
    check("จำกิจการในเครื่อง", pg.evaluate("localStorage.getItem('wh-biz')") == "ls")
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300); pg.screenshot(path="/tmp/th/wh_biz_phone.png")
    real = [e for e in errs if "Warning:" not in e]; check("หน้ารายจ่ายไม่มี error", not real, real[:5])
    # หน้าสต๊อก: ใช้กิจการเดียวกัน
    pg.goto(pg.url.replace("tab=buy", "tab=stock")); pg.wait_for_selector(".biz"); pg.wait_for_timeout(500)
    check("สต๊อก: ปุ่มครบ (มีคลังกลาง ไม่มีบ้าน)", pg.locator(".biz button").all_inner_texts() == ["ทุกกิจการ", "คลังกลาง", "ร้านลาบ", "โรงลูกชิ้น", "ซัน", "เกด", "ก๋วยเตี๋ยว"], pg.locator(".biz button").all_inner_texts())
    body = pg.inner_text("body")
    check("สต๊อก: จำร้านลาบจากหน้ารายจ่าย + ข้อความยังไม่นับของเหลือ", chip(pg, "ร้านลาบ").get_attribute("aria-pressed") == "true" and "ร้านลาบยังไม่ได้นับของเหลือ" in body, body[:300])
    check("สต๊อก ร้านลาบ: ของในคลังกลางสำหรับร้านลาบ (ไม่มีไม้เสียบ)", "ของในคลังกลางสำหรับร้านลาบ" in body and "ไม้เสียบ" not in body)
    chip(pg, "ซัน").click(); pg.wait_for_timeout(300); body = pg.inner_text("body")
    check("สต๊อก ซัน: ไม้เสียบ 120 ที่ร้านซัน", "สต๊อกที่ซัน" in body and "120" in body, body[:400])
    chip(pg, "ทุกกิจการ").click(); pg.wait_for_timeout(300); body = pg.inner_text("body")
    check("ทุกกิจการ: ตารางสต๊อกทุกที่ + สต๊อกคลังกลาง", "สต๊อกทุกที่" in body and "สต๊อกคลังกลาง" in body)
    chip(pg, "คลังกลาง").click(); pg.wait_for_timeout(300); body = pg.inner_text("body")
    check("คลังกลาง: ไม่มีตารางสต๊อกทุกที่ · มีรายละเอียดสต๊อก", "สต๊อกทุกที่" not in body and "รายละเอียดสต๊อก" in body)
    pg.goto(pg.url.replace("tab=stock", "tab=buy")); pg.wait_for_selector(".biz"); pg.wait_for_timeout(300)
    check("กลับหน้ารายจ่าย: เลือกคลังกลางไว้ → ทุกกิจการ", chip(pg, "ทุกกิจการ").get_attribute("aria-pressed") == "true")
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
