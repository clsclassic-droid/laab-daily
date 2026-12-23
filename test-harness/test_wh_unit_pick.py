# ทดสอบ (23 ธ.ค. 2569 12:56): เลือกหน่วยที่แสดง ถุง/กก. ต่อสินค้า (inv_items.show_pack) + ย้ายของเป็นถุง + ยอด 10 × 35 = 350 พอดี
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-23"
it = lambda i, n, **k: {"id": i, "name": n, "category": "ค่าน้ำแข็ง", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "main", "def_paid_from": "pool", "sort_order": 1, "show_pack": None, **k}
ice = it("i", "น้ำแข็ง", buy_unit="ถุง", pack_qty=18)
def seed(**k): return {"inv_items": [{**ice, **k}, it("z", "เกลือ")], "inv_categories": [{"id": "c", "name": "ค่าน้ำแข็ง", "group_id": "g", "sort_order": 1, "is_active": True}],
  "inv_cat_groups": [{"id": "g", "name": "เครื่องดื่ม", "sort_order": 1, "is_active": True}], "stores": [],
  "inv_purchases": [{"id": "p1", "item_id": "i", "purchase_date": "2026-12-22", "qty": 180, "unit_price": 1.9444, "amount": 350, "for_loc": "main", "paid_from": "pool", "created_at": "2026-12-22T10:00:00"}],
  "inv_moves": [{"id": "m1", "item_id": "i", "move_date": D, "kind": "draw", "qty": 54, "from_loc": "main", "to_loc": "ls", "unit_cost": 2, "unit_vat": 0, "source": "wh", "created_at": D + "T10:00:00"},
                {"id": "m2", "item_id": "i", "move_date": D, "kind": "draw", "qty": 5, "from_loc": "main", "to_loc": "ns", "unit_cost": 2, "unit_vat": 0, "source": "wh", "created_at": D + "T11:00:00"}]}
rpc = {"inv_main_stock": [{"item_id": "i", "qty": 1350, "avg_cost": 2, "value": 2700}, {"item_id": "z", "qty": 4, "avg_cost": 1, "value": 4}],
       "inv_loc_stock": [{"item_id": "i", "location": "main", "qty": 1350}, {"item_id": "z", "location": "main", "qty": 4}],
       "inv_last_prices": [{"item_id": "i", "purchase_date": "2026-12-22", "unit_price": 1.9444, "qty": 180}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
log = lambda pg, t, op: [l for l in pg.evaluate("window.__log") if l.get("table") == t and l["op"] == op]
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed(), rpc, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.wait_for_selector(".biz"); pg.wait_for_timeout(400)
    for c in pg.locator(".qct").all(): c.click(); pg.wait_for_timeout(100)
    row = lambda t: pg.locator(".qi", has=pg.locator(".qn b", has_text=t)).first
    row("น้ำแข็ง").locator(".qn").click(); pg.wait_for_timeout(400); k = row("น้ำแข็ง").locator(".qpeek")
    sw = row("น้ำแข็ง").locator(".qm .qu.sw"); check("ไม่มีปุ่มเลือกหน่วยข้างยอดเหลือแล้ว", k.locator(".unitpick").count() == 0)
    t = k.inner_text(); check("เริ่มตามหน่วยข้างจำนวน = ถุง", sw.inner_text() == "ถุง" and "คลังกลาง 75 ถุง" in t and "3 ถุง" in t and "10 ถุง" in t, t)
    k.get_by_text("ดูประวัติทั้งหมด").click(); pg.wait_for_timeout(500); t = k.inner_text(); check("ประวัติทั้งหมดเป็นถุง ราคาต่อถุง", "35.00/ถุง" in t and "กก. " not in t, t)
    sw.click(); pg.wait_for_timeout(300); t = k.inner_text(); check("แตะหน่วยข้างจำนวน = เปลี่ยนทั้งยอดเหลือและประวัติ", sw.inner_text() == "กก." and "คลังกลาง 1,350 กก." in t and "180 กก." in t and "1.94/กก." in t, t)
    check("จำลงฐานข้อมูล", log(pg, "inv_items", "update")[-1]["patch"] == {"show_pack": False}, log(pg, "inv_items", "update"))
    k.get_by_text("ปิดประวัติทั้งหมด").click(); row("น้ำแข็ง").locator(".qn").click(); pg.wait_for_timeout(200); check("หุบแล้ว บรรทัดเหลือเป็นหน่วยเดียวกัน", "1,350 กก." in row("น้ำแข็ง").inner_text(), row("น้ำแข็ง").inner_text())
    sw.click(); pg.wait_for_timeout(200); check("สลับตอนหุบ", "75 ถุง" in row("น้ำแข็ง").inner_text(), row("น้ำแข็ง").inner_text()); row("น้ำแข็ง").locator(".qn").click(); pg.wait_for_timeout(300)
    row("เกลือ").locator(".qn").click(); pg.wait_for_timeout(300); check("ไม่มีหน่วยซื้อ = ไม่มีปุ่ม", row("เกลือ").locator(".qu.sw").count() == 0)
    q = row("น้ำแข็ง").locator(".qm .qx").first; q.click(); q.fill("10"); q.evaluate("e=>e.blur()"); pg.wait_for_timeout(700); n = log(pg, "inv_purchases", "insert")
    r = n[-1].get("rows", n[-1].get("row", n[-1])) if n else {}; r = r[0] if isinstance(r, list) else r
    check("ใส่แค่ 10 ถุง (ราคาครั้งก่อน) = 350 พอดี เก็บ 180 กก.", r.get("amount") == 350 and r.get("qty") == 180, n)
    sw.click(); pg.wait_for_timeout(300); check("ซื้อแล้ว สลับเป็น กก.: ช่องจำนวน 180 ยอดรวมคงเดิม ไม่บันทึกทับ", row("น้ำแข็ง").locator(".qm .qx").first.input_value() == "180" and row("น้ำแข็ง").locator(".qtot").input_value() == "350" and not log(pg, "inv_purchases", "update"), row("น้ำแข็ง").inner_text()); sw.click(); pg.wait_for_timeout(200)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300); check("มือถือไม่ล้น", pg.evaluate("document.documentElement.scrollWidth") <= 392); row("น้ำแข็ง").screenshot(path="/tmp/th/unit_m.png"); b.close()
    sd = seed(); sd["inv_purchases"] += [{"id": "q%d" % n, "item_id": "i", "purchase_date": D, "qty": 18 * n, "unit_price": 2, "amount": 36 * n, "for_loc": "main", "paid_from": "pool", "created_at": D + "T1%d:00:00" % n} for n in (1, 2)]
    b, pg, e3 = open_page(p, sd, rpc, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.wait_for_selector(".biz"); pg.wait_for_timeout(400); errs += e3
    for c in pg.locator(".qct").all(): c.click(); pg.wait_for_timeout(100)
    m = row("น้ำแข็ง").locator(".qml"); vals = lambda: [x.input_value() for x in m.locator(".qx").all()]; check("หลายรายการ: เริ่มเป็นถุง", vals() == ["1", "36", "2", "36"], vals())
    m.locator(".qu.sw").first.click(); pg.wait_for_timeout(200); check("หลายรายการ: แตะหน่วยสลับทุกบรรทัด", vals() == ["18", "2", "36", "2"], vals()); b.close()
    # หน้าสต๊อก
    b, pg, e2 = open_page(p, seed(show_pack=True), rpc, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.wait_for_selector(".biz"); pg.wait_for_timeout(500)
    st = pg.locator(".qi.st", has=pg.locator(".qn b", has_text="น้ำแข็ง")).first; check("สต๊อกโชว์ 75 ถุง", "75 ถุง" in " ".join(st.locator(".sq").inner_text().split()), st.inner_text())
    st.locator(".qn").click(); pg.wait_for_timeout(200); st.locator(".stq input").fill("4"); t = st.inner_text(); check("พิมพ์ 4 ถุง: บอก 72 กก. ต้นทุน 144", "= 72 กก." in t and "144.00" in t and "36.00/ถุง" in t, t)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(200); st.screenshot(path="/tmp/th/unit_st.png")
    st.locator(".sta button", has_text="ย้าย").first.click(); pg.wait_for_timeout(600); m = pg.evaluate("window.__db.inv_moves").pop(); check("ย้าย 4 ถุง เก็บ 72 กก.", m["qty"] == 72 and m["to_loc"] == "ls", m)
    def again():   # ฐานข้อมูลจำลองไม่ใส่ created_at ให้แถวใหม่ → เปิดหน้าใหม่หลังบันทึก
        global b, pg, st, e2
        b.close(); errs.extend(x for x in e2 if "localeCompare" not in x and "error occurred in the" not in x)
        b, pg, e2 = open_page(p, seed(show_pack=True), rpc, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.wait_for_selector(".biz"); pg.wait_for_timeout(500)
        st = pg.locator(".qi.st", has=pg.locator(".qn b", has_text="น้ำแข็ง")).first
    again(); st.locator(".qn").click(); pg.wait_for_timeout(200); st.locator(".stq input").fill("9"); st.locator(".stu .qu.sw").click(); pg.wait_for_timeout(200); check("สลับหน่วยแล้วล้างจำนวน", st.locator(".stq input").input_value() == "")
    st.get_by_role("button", name="ดูประวัติ").click(); pg.wait_for_timeout(500)
    units = lambda: (st.locator(".sq .qu.sw").inner_text(), st.locator(".stu .qu.sw").inner_text(), set(st.locator("table.grid .qu.sw").all_inner_texts()))
    check("สต๊อก: 3 จุดเป็น กก.", units() == ("กก.", "กก.", {"กก."}), units())
    st.locator(".sq .qu.sw").click(); pg.wait_for_timeout(300); check("แตะหน่วยยอดบน = เปลี่ยนทั้งการ์ด การ์ดไม่หุบ", units() == ("ถุง", "ถุง", {"ถุง"}), units())
    st.screenshot(path="/tmp/th/unit_tap.png")
    st.locator("table.grid .qu.sw").first.click(); pg.wait_for_timeout(300); check("แตะหน่วยในประวัติ = เปลี่ยนทั้งการ์ด", units() == ("กก.", "กก.", {"กก."}) and "1,350" in st.locator(".sq").inner_text(), units())
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(200); check("สต๊อกมือถือไม่ล้น", pg.evaluate("document.documentElement.scrollWidth") <= 392); pg.set_viewport_size({"width": 1024, "height": 1100})
    st.locator(".stq input").fill("7"); st.locator(".sta button", has_text="ย้าย").first.click(); pg.wait_for_timeout(600); m = pg.evaluate("window.__db.inv_moves").pop(); check("ย้าย 7 กก. เก็บ 7", m["qty"] == 7, m)
    again()
    trs = pg.locator("table.grid tr", has=pg.get_by_role("button", name="แก้", exact=True)); trs.nth(0).get_by_role("button", name="แก้", exact=True).click(); pg.wait_for_timeout(300); check("แก้รายการ 54 กก. = 3 ถุง", st.locator(".stq input").input_value() == "3", st.locator(".stq input").input_value())
    st.get_by_role("button", name="บันทึกที่แก้").click(); pg.wait_for_timeout(500); check("บันทึกซ้ำ ยังเป็น 54", [x for x in pg.evaluate("window.__db.inv_moves") if x["id"] == "m1"][0]["qty"] == 54)
    trs.nth(1).get_by_role("button", name="แก้", exact=True).click(); pg.wait_for_timeout(300); check("หารไม่ลงตัว (5 กก.) แก้เป็น กก.", st.locator(".stq input").input_value() == "5" and st.locator(".stu .qu.sw").inner_text() == "กก.", st.inner_text())
    errs += e2; real = [x for x in errs if "Warning:" not in x and "rpc" not in x]; check("ไม่มี error", not real, real[:3]); b.close()
print("สรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
