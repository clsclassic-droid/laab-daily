# ทดสอบ (22 ธ.ค. 2569 19:33): หน้ารายจ่าย แตะชื่อสินค้า = ของเหลือ + ประวัติซื้อ/ย้ายล่าสุด 5 รายการ + ดูทั้งหมด
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-22"
it = lambda i, n, c="ค่าเนื้อ", u="กก.": {"id": i, "name": n, "category": c, "unit": u, "is_active": True, "tier": 1, "def_for_loc": "ls", "def_paid_from": "pool", "sort_order": 1}
n = [0]
def buy(i, d, q, a, loc="ls", **k): n[0] += 1; return {"id": "p%d" % n[0], "item_id": i, "purchase_date": d, "qty": q, "amount": a, "unit_price": a / q, "for_loc": loc, "paid_from": "pool", "vendor_name": "เจ๊ติ๊ก", "created_at": d + "T10:00:00", **k}
seed = {"inv_items": [it("a", "พวงนม"), it("b", "ดีวัว"), it("c", "ค่าขยะ", "บริการ", "ครั้ง"), it("d", "ของใหม่"), it("e", "สองบิล")],
  "inv_categories": [{"id": "c1", "name": "ค่าเนื้อ", "group_id": "g", "sort_order": 1, "is_active": True}, {"id": "c2", "name": "บริการ", "group_id": "g", "sort_order": 2, "is_active": True, "is_service": True}],
  "inv_cat_groups": [{"id": "g", "name": "วัตถุดิบ", "sort_order": 1, "is_active": True}], "stores": [],
  "inv_purchases": [buy("a", "2026-12-21", 27, 6750), buy("a", "2026-12-13", 34.5, 8625), buy("a", "2026-12-08", 26.7, 6675), buy("a", "2026-12-04", 24.2, 6050), buy("a", "2026-11-30", 20.9, 5225, "main"), buy("a", "2026-12-25", 99, 9900),
                    buy("b", "2026-12-12", 3.2, 896), buy("b", "2026-12-10", 2, 560, paid_from="ic", paid_entity="NS", vendor_name="ก๋วยเตี๋ยว"), buy("c", "2026-12-20", 1, 20), buy("e", D, 1, 100), buy("e", D, 2, 200)],
  "inv_moves": [{"id": "m1", "item_id": "a", "move_date": "2026-12-15", "kind": "draw", "qty": 20.9, "from_loc": "main", "to_loc": "ls", "created_at": "2026-12-15T10:00:00"}, {"id": "m2", "item_id": "a", "move_date": "2026-12-14", "kind": "waste", "qty": 1, "from_loc": "main", "to_loc": None, "note": "เน่า", "created_at": "2026-12-14T10:00:00"}]}
rpc = {"inv_main_stock": [{"item_id": "a", "qty": 5, "avg_cost": 250, "value": 1250}], "inv_loc_stock": [{"item_id": "a", "location": "main", "qty": 5}, {"item_id": "a", "location": "gbk", "qty": 2}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.wait_for_selector(".biz"); pg.wait_for_timeout(400)
    for c in pg.locator(".qct").all(): c.click(); pg.wait_for_timeout(100)
    row = lambda t: pg.locator(".qi", has=pg.locator(".qn b", has_text=t)).first
    def opn(t): row(t).locator(".qn").click(); pg.wait_for_timeout(400); return row(t).locator(".qpeek")
    check("ยังไม่แตะ = ไม่มีประวัติ", pg.locator(".qpeek").count() == 0)
    k = opn("พวงนม"); s = k.locator(".qpk-s").inner_text(); check("ของเหลือทุกที่", "คลังกลาง 5 กก." in s and "เกด 2 กก." in s and "ใช้หมดแล้ว" in s, s)
    r = k.locator(".qpk-t tr").all_inner_texts(); check("5 รายการล่าสุด ใหม่สุดก่อน ไม่เกินวันที่เลือก", len(r) == 5 and "21 ธ.ค." in r[0] and "6,750.00" in r[0] and "99" not in r[0], r)
    check("ย้าย คลังกลาง → ร้านลาบ", "ย้าย" in r[1] and "คลังกลาง → ร้านลาบ" in r[1] and "20.9" in r[1], r[1]); check("ของเสียติดลบ + หมายเหตุ", "ของเสีย" in r[2] and "−1" in r[2] and "เน่า" in r[2], r[2])
    pg.locator(".qi.open").first.screenshot(path="/tmp/th/peek.png")
    k.get_by_text("ดูประวัติทั้งหมด").click(); pg.wait_for_timeout(500); t = k.inner_text(); check("ดูทั้งหมด = ตารางรายเดือน", "ยกมาต้นเดือน" in t and k.locator("table.grid tbody tr").count() >= 6, t[:200])
    g = k.locator("table.grid tbody tr").all_inner_texts(); check("ตารางรายเดือน: ใหม่สุดบนสุด ยกมาล่างสุด", "ยกมาต้นเดือน" in g[-1] and [int(x.split()[0]) for x in g[:-1]] == sorted([int(x.split()[0]) for x in g[:-1]], reverse=True), g)
    ba = [float(x.split()[-1].replace('−','-')) for x in g]; check("ยอดคงเหลือยังคิดถูก (ยกมา 20.9 → 19.9 → −1)", ba[-1] == 20.9 and "−1" in g[1].split()[-1] or "-1" in g[1].split()[-1], g)
    k.get_by_text("ปิดประวัติทั้งหมด").click(); check("ปิดแล้วกลับเป็น 5 รายการ", k.locator(".qpk-t tr").count() == 5)
    k = opn("ดีวัว"); t = k.inner_text(); check("ของซื้อให้ร้านตรง = ไม่มีสต๊อก", "ไม่มีสต๊อก" in t and "ใช้หมดแล้ว" in t, t); check("เอาจากร้านอื่น = ย้าย", "ก๋วยเตี๋ยว → ร้านลาบ" in t, t)
    k.get_by_text("ดูประวัติทั้งหมด").click(); pg.wait_for_timeout(500); check("ตารางรายเดือน: เอาจากร้านอื่น = ย้าย", "ตั้งหนี้ระหว่างร้าน" in k.inner_text(), k.inner_text())
    k = opn("ค่าขยะ"); check("ค่าบริการไม่โชว์สต๊อก แต่มีประวัติ", k.locator(".qpk-s").count() == 0 and k.locator(".qpk-t tr").count() == 1)
    k = opn("ของใหม่"); check("ไม่เคยซื้อ", "ยังไม่มีประวัติ" in k.inner_text(), k.inner_text())
    k = opn("สองบิล"); check("ซื้อวันนี้หลายรายการ ก็ดูได้", k.locator(".qpk-t tr").count() == 2 and row("สองบิล").locator(".qml").count() == 1)
    check("เปิดดูแล้วไม่บันทึกอะไร", pg.evaluate("window.__log.filter(l=>l.op!=='rpc').length") == 0, pg.evaluate("window.__log"))
    q = row("ดีวัว").locator(".qm .qx").first; q.click(); q.fill("4"); row("ดีวัว").locator(".qm .qx").nth(1).fill("280"); row("ดีวัว").locator(".qn b").first.evaluate("e=>document.activeElement.blur()"); pg.wait_for_timeout(700); x = row("ดีวัว").locator(".qpeek"); 
    if x.locator(".qpk-t").count() == 0: x.get_by_text("ปิดประวัติทั้งหมด").click()
    check("ซื้อเพิ่มแล้วประวัติขึ้นทันที", "22 ธ.ค." in x.locator(".qpk-t tr").first.inner_text(), x.inner_text())
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300); check("มือถือไม่ล้น", pg.evaluate("document.documentElement.scrollWidth") <= 392); row("พวงนม").screenshot(path="/tmp/th/peek_m.png")
    real = [x for x in errs if "Warning:" not in x and "rpc" not in x]; check("ไม่มี error", not real, real[:3]); b.close()
print("สรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
