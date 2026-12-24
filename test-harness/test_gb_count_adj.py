# ทดสอบ (24 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): แถวปรับยอดนับ — ป้าย + เลขนับจริง + ปุ่มลบข้างชื่อ ไม่มีปุ่มแก้ · ลบแล้วสต๊อกกลับทันที
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-16"
def it(i, n): return {"id": i, "name": n, "category": "ลูกชิ้นปิ้ง", "unit": "ไม้", "is_produced": True, "is_active": True, "tier": 1, "sort_order": 1, "ft_product_id": None, "carries_over": True}
def mv(i, item, q, f, t, kind, src, tm, note=None): return {"id": i, "move_date": D, "item_id": item, "qty": q, "from_loc": f, "to_loc": t, "kind": kind, "source": src, "note": note, "created_at": D + "T" + tm + "+00:00", "created_by": None, "amount": None, "ft_sale_id": None, "ft_sales": None}
seed = {"inv_items": [it("s1", "ลูกชิ้นเนื้อปิ้ง"), it("s2", "ลูกชิ้นหมูปิ้ง")],
        "inv_moves": [mv("m1", "s1", 749, None, "factory", "produce", "ft-skewer", "09:00:00"), mv("m2", "s2", 414, None, "factory", "produce", "ft-skewer", "09:00:00"),
                      mv("m3", "s1", 199, "factory", "gbk", "draw", "gb-move", "10:38:00"), mv("m4", "s2", 50, "factory", "gbk", "draw", "gb-move", "10:38:00"),
                      mv("a1", "s1", 350, "factory", None, "adjust", "gb-count", "10:42:00", "นับจริง 200 (ระบบ 550)"), mv("a2", "s2", 100, None, "factory", "adjust", "gb-count", "10:42:00", "นับจริง 464 (ระบบ 364)"),
                      mv("o1", "s1", 40, "factory", None, "adjust", "ft-skewer-adj", "11:00:00", "กรอกไม้ของบิล 7 ธ.ค. หลังนับสต๊อกแล้ว"),
                      {**mv("o0", "s1", 40, None, "factory", "produce", "ft-skewer", "11:00:00"), "move_date": "2026-12-07"}],
        "inv_sale_items": [], "inv_counts": [{"id": "c1", "count_date": D, "location": "factory", "kind": "spot", "item_id": "s1", "qty": 200}, {"id": "c2", "count_date": D, "location": "factory", "kind": "spot", "item_id": "s2", "qty": 464}], "daily_sales": [], "cash_counts": [], "items": [], "daily_purchases": [], "profiles": [],
        "ft_sales": [], "ft_products": [], "journal_entries": [], "journal_lines": [], "inv_purchases": [], "employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/gb/index.html?d=" + D + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*")
    pg.set_viewport_size({"width": 774, "height": 1000})
    pg.wait_for_selector("text=ปรับยอดนับ"); pg.wait_for_timeout(400)
    adj = pg.locator("tr.adj")
    stock = lambda: [pg.locator(".card", has_text="สต๊อกไม้ปิ้งที่โรงงาน").locator("tbody tr").nth(i).locator("td").nth(1).inner_text() for i in (0, 1)]
    check("แถวปรับยอด 2 + แถวนับไปแล้ว 1", adj.count() == 3, adj.count())
    beef, pork = pg.locator("tr.adj", has_text="นับจริง 200 (ระบบ 550)"), pg.locator("tr.adj", has_text="นับจริง 464 (ระบบ 364)")
    check("เลขและเครื่องหมาย", "−350" in beef.inner_text() and "+100" in pork.inner_text(), (beef.inner_text(), pork.inner_text()))
    check("ไม่มีปุ่มแก้ในแถวปรับยอด", adj.get_by_role("button", name="แก้", exact=True).count() == 0)
    check("แถวย้ายของยังมีปุ่มแก้", pg.get_by_role("button", name="แก้", exact=True).count() == 2)
    off = pg.locator("tr.adj", has_text="นับไปแล้ว")
    check("แถวนับไปแล้ว ดูอย่างเดียว บอกบิล", off.count() == 1 and off.get_by_role("button").count() == 0 and "บิล 7 ธ.ค." in off.inner_text())
    check("สต๊อกก่อนลบ", stock() == ["200", "464"], stock())
    for w in (774, 390):
        pg.set_viewport_size({"width": w, "height": 1000}); bb = beef.get_by_role("button", name="ลบ").bounding_box()
        check("จอ %d เห็นปุ่มลบไม่ต้องปัด" % w, bb["x"] + bb["width"] <= w, bb)
        beef.scroll_into_view_if_needed(); pg.screenshot(path="/tmp/th/gb_adj_%d.png" % w)
    pg.evaluate("window.__c=[]; window.confirm=(t)=>{window.__c.push(t); return false}; null")
    beef.get_by_role("button", name="ลบ").click(); pg.wait_for_timeout(300)
    check("กดยกเลิก ไม่ลบ", adj.count() == 3 and stock() == ["200", "464"])
    check("คำถามก่อนลบบอกเลข", "นับจริง 200 (ระบบ 550)" in pg.evaluate("window.__c[0]||''"))
    pg.evaluate("window.confirm=()=>true; null")
    beef.get_by_role("button", name="ลบ").click(); pg.wait_for_timeout(700)
    check("ลบเนื้อ → แถวหักคู่ไปด้วย (550+40) หมูไม่เปลี่ยน", adj.count() == 1 and stock() == ["590", "464"], (adj.count(), stock()))
    check("ยอดนับที่จำไว้ของเนื้อหาย ของหมูอยู่", [c["id"] for c in pg.evaluate("window.__db.inv_counts")] == ["c2"])
    check("ไม่มี error", not [e for e in errs if "ERR_FAILED" not in e], errs[:2]); b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
