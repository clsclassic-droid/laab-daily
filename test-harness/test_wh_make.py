# ทดสอบ (16 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย"): หน้าสต๊อก การ์ด "ทำของ" — เลือกสินค้าที่ทำ → ใส่สูตรครั้งล่าสุด
#   ต้นทุนรวม/ต่อขวด จากราคาเฉลี่ยคลังกลาง · บันทึกเรียก wh_make_save · รายการทำของวันนี้ แก้/ลบ · ตารางย้ายของไม่โชว์แถวทำของ
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-16"
it = lambda i, n, u, c="ค่าเครื่องดื่ม(ไม่มีแอลกอฮอล์)": {"id": i, "name": n, "unit": u, "category": c, "is_active": True, "tier": 1, "def_for_loc": "ns", "sort_order": 1}
seed = {"inv_items": [it("ole", "โอเลี้ยง", "ขวด"), it("kek", "เก๊กฮวย", "ขวด"), it("sug", "น้ำตาลทรายขาว(ไม่แพ็ค)", "กก.", "ค่าเครื่องปรุง/ของแห้ง"),
                      it("wat", "น้ำดื่ม", "ขวด"), it("pow", "ผงโอเลี้ยง", "ถุง", "ค่าเครื่องปรุง/ของแห้ง")],
  "inv_categories": [], "inv_cat_groups": [], "stores": [],
  # ครั้งก่อน (10 ธ.ค.) ทำโอเลี้ยง 20 ขวด เก็บที่ร้านก๋วยเตี๋ยว โดยแม่อ้อย: น้ำตาล 2 กก. ผง 1 ถุง
  "inv_makes": [{"id": "mk0", "make_date": "2026-12-10", "item_id": "ole", "qty": 20, "to_loc": "ns", "maker": "แม่อ้อย", "created_at": "2026-12-10T05:00:00Z"},
                {"id": "mk1", "make_date": D, "item_id": "kek", "qty": 40, "to_loc": "ns", "maker": "แม่อ้อย", "note": None, "created_at": "2026-12-16T03:00:00Z"}],
  "inv_moves": [
    {"id": "m0a", "move_date": "2026-12-10", "kind": "use", "item_id": "sug", "qty": 2, "from_loc": "main", "to_loc": None, "make_id": "mk0", "created_at": "2026-12-10T05:00:00Z"},
    {"id": "m0b", "move_date": "2026-12-10", "kind": "use", "item_id": "pow", "qty": 1, "from_loc": "main", "to_loc": None, "make_id": "mk0", "created_at": "2026-12-10T05:00:00Z"},
    {"id": "m1a", "move_date": D, "kind": "use", "item_id": "sug", "qty": 3, "from_loc": "main", "to_loc": None, "make_id": "mk1", "unit_cost": 23.6, "unit_vat": 0, "created_at": "2026-12-16T03:00:00Z"},
    {"id": "m1b", "move_date": D, "kind": "produce", "item_id": "kek", "qty": 40, "from_loc": None, "to_loc": "main", "make_id": "mk1", "unit_cost": 1.77, "unit_vat": 0, "source": "make", "created_at": "2026-12-16T03:00:00Z"},
    {"id": "m1c", "move_date": D, "kind": "draw", "item_id": "kek", "qty": 40, "from_loc": "main", "to_loc": "ns", "make_id": "mk1", "unit_cost": 1.77, "unit_vat": 0, "source": "make", "created_at": "2026-12-16T03:00:00Z"},
    {"id": "m9", "move_date": D, "kind": "draw", "item_id": "wat", "qty": 6, "from_loc": "main", "to_loc": "ls", "source": "wh", "unit_cost": 6, "unit_vat": 0, "created_at": "2026-12-16T02:00:00Z"}]}
rpc = {"inv_main_stock": [{"item_id": "sug", "qty": 34, "value": 802.4, "avg_cost": 23.6}, {"item_id": "wat", "qty": 100, "value": 600, "avg_cost": 6},
                          {"item_id": "pow", "qty": 5, "value": 600, "avg_cost": 120}, {"item_id": "ole", "qty": 16, "value": 320, "avg_cost": 20}],
       "inv_loc_stock": [], "inv_last_prices": [], "wh_make_save": [], "wh_make_delete": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def rpcs(pg, n): return [x for x in pg.evaluate("window.__log") if x.get("op") == "rpc" and x.get("name") == n]
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=stock&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".mkcard"); pg.wait_for_timeout(300)
    card = pg.locator(".mkcard")
    t = card.inner_text()
    check("การ์ดทำของ โชว์รายการวันนี้ เก๊กฮวย 40 ขวด ก๋วยเตี๋ยว ต้นทุน 70.80", "ทำของ วันนี้ (1)" in t and "เก๊กฮวย" in t and "70.80" in t and "โดยแม่อ้อย" in t, t)
    draws = pg.locator(".card", has_text="ย้าย / ของเสีย วันนี้").inner_text()
    check("ตารางย้ายของวันนี้ ไม่โชว์แถวทำของ (เหลือ น้ำดื่ม 1 รายการ)", "(1 รายการ)" in draws and "น้ำดื่ม" in draws and "เก๊กฮวย" not in draws, draws)
    card.locator("button", has_text="+ ทำของ").click(); pg.wait_for_timeout(200)
    card.locator(".mkrow input").first.fill("โอเลี้ยง"); pg.wait_for_timeout(150)
    card.locator(".mkhits .chip", has_text="โอเลี้ยง").first.click(); pg.wait_for_timeout(500)
    t = card.inner_text()
    check("เลือกโอเลี้ยง → ใส่สูตรครั้งล่าสุด (น้ำตาล 2 · ผง 1) + คนทำ แม่อ้อย", "ใส่วัตถุดิบตามครั้งล่าสุด" in t and card.locator(".mkin input.num").count() == 2
          and card.locator(".mkin input.num").nth(0).input_value() == "2" and card.locator("input[placeholder='เช่น แม่อ้อย']").input_value() == "แม่อ้อย", t)
    check("เก็บไว้ที่ ร้านก๋วยเตี๋ยว (ตามครั้งก่อน)", "on" in card.locator(".segbar button", has_text="ร้านก๋วยเตี๋ยว").get_attribute("class"))
    card.locator("label.mkrow", has_text="ได้").locator("input").fill("30")
    # เพิ่มน้ำดื่ม 6 ขวด
    card.locator(".mkin input:not(.num)").last.fill("น้ำดื่ม"); pg.wait_for_timeout(150)
    card.locator(".mkhits .chip", has_text="น้ำดื่ม").first.click(); pg.wait_for_timeout(150)
    card.locator(".mkin input.num").nth(2).fill("6"); pg.wait_for_timeout(150)
    t = card.inner_text()
    # 2×23.6 + 1×120 + 6×6 = 47.2 + 120 + 36 = 203.20 · ÷30 = 6.77
    check("ต้นทุนรวม 203.20 · ต่อขวด 6.77", "203.20" in t and "6.77" in t, t)
    card.locator(".mkin input.num").nth(1).fill("9"); pg.wait_for_timeout(100)
    check("ผง 9 ถุง > มี 5 → เตือนเกินที่มี", "เกินที่มี" in card.inner_text())
    card.locator(".mkin input.num").nth(1).fill("1")
    card.locator("button", has_text="บันทึก").first.click(); pg.wait_for_timeout(500)
    r = rpcs(pg, "wh_make_save")
    a = r[-1]["args"]["p"] if r else {}
    check("บันทึก → wh_make_save ส่งครบ", a.get("item_id") == "ole" and a.get("qty") == 30 and a.get("to_loc") == "ns" and a.get("maker") == "แม่อ้อย" and a.get("date") == D
          and sorted((x["item_id"], x["qty"]) for x in a.get("inputs", [])) == [("pow", 1), ("sug", 2), ("wat", 6)], a)
    check("บันทึกแล้วปิดฟอร์ม", card.locator(".mkform").count() == 0)
    # แก้รายการวันนี้
    card.locator("tr", has_text="เก๊กฮวย").locator("button", has_text="แก้").click(); pg.wait_for_timeout(400)
    check("แก้ → ฟอร์มโหลด เก๊กฮวย 40 · น้ำตาล 3", "กำลังแก้รายการทำของวันนี้" in card.inner_text() and card.locator("label.mkrow", has_text="ได้").locator("input").input_value() == "40"
          and card.locator(".mkin input.num").first.input_value() == "3", card.inner_text())
    card.locator("button", has_text="บันทึกที่แก้").click(); pg.wait_for_timeout(500)
    check("แก้แล้วบันทึก → ส่ง id เดิม mk1", rpcs(pg, "wh_make_save")[-1]["args"]["p"].get("id") == "mk1")
    card.locator("tr", has_text="เก๊กฮวย").locator("button", has_text="ลบ").click(); pg.wait_for_timeout(400)
    check("ลบ → wh_make_delete(mk1)", rpcs(pg, "wh_make_delete") and rpcs(pg, "wh_make_delete")[-1]["args"] == {"p_id": "mk1"})
    # ไม่ใส่สินค้า/จำนวน
    card.locator("button", has_text="+ ทำของ").click(); pg.wait_for_timeout(150)
    card.locator("button", has_text="บันทึก").first.click(); pg.wait_for_timeout(150)
    check("ไม่เลือกสินค้า → เตือน", "เลือกสินค้าที่ทำ" in card.inner_text())
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5])
    # ภาพมือถือ
    pg.set_viewport_size({"width": 390, "height": 900}); card.locator(".mkrow input").first.fill("โอ"); pg.wait_for_timeout(150)
    card.locator(".mkhits .chip", has_text="โอเลี้ยง").first.click(); pg.wait_for_timeout(500)
    card.screenshot(path="/tmp/th/wh_make_phone.png")
    pg.set_viewport_size({"width": 1024, "height": 900}); pg.wait_for_timeout(200); card.screenshot(path="/tmp/th/wh_make_ipad.png")
    b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
