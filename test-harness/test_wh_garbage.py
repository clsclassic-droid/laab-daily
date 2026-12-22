# ทดสอบ (14 ธ.ค. 2569): ค่าเก็บขยะ หน้าซื้อของ (ใส่แค่ยอดรวม → จำนวน 1 · คชจ.ของร้านนั้น · เงินกองกลาง)
#                       + คชจ.คงที่ หัวข้อ "ภาษี / ค่าธรรมเนียม"
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-14"
def item(i, n, loc, s): return {"id": i, "name": n, "category": "ค่าเก็บขยะ", "unit": "วัน", "is_active": True, "tier": 1, "def_for_loc": loc, "def_paid_from": "pool", "sort_order": s}
ENTS = [("LS", "ร้านลาบ"), ("NS", "ร้านก๋วยเตี๋ยว"), ("FT", "โรงลูกชิ้น"), ("GBS", "ซัน"), ("GBK", "เกด")]
BASES = ["6110", "6120", "6130", "6360", "6370", "6371", "6372", "6373", "6374", "6390"]
seed = {"inv_items": [item("i1", "ค่าเก็บขยะ ร้านลาบ", "ls", 1), item("i5", "ค่าเก็บขยะ เกด", "gbk", 5)],
  "inv_categories": [{"id": "c1", "name": "ค่าเก็บขยะ", "group_id": "g1", "sort_order": 50, "is_active": True, "is_service": True}],
  "inv_cat_groups": [{"id": "g1", "name": "บรรจุภัณฑ์ ของใช้ แก๊ส", "sort_order": 30, "is_active": True, "home_only": False}], "stores": [], "inv_purchases": [],
  "accounts": [{"code": f"{b}-{e}", "name": f"{b}-{e}", "entity": e} for b in BASES for (e, _) in ENTS],
  "monthly_expenses": [], "fixed_subs": [], "fixed_sub_amounts": [], "home_fixed": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=buy&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("text=ค่าเก็บขยะ"); pg.click("text=ค่าเก็บขยะ >> nth=0"); pg.wait_for_timeout(300)
    row = pg.locator(".qi", has_text="ค่าเก็บขยะ เกด")
    check("มีแถว ค่าเก็บขยะ เกด", row.count() == 1, row.count())
    tot = row.locator("input.qtot"); tot.fill("20"); tot.blur(); pg.wait_for_timeout(600)
    ins = [l for l in pg.evaluate("window.__log") if l["op"] == "insert" and l["table"] == "inv_purchases"]
    check("ใส่แค่ยอดรวม 20 → บันทึก 1 ครั้ง", len(ins) == 1, ins)
    if ins:
        r = ins[0]["rows"][0]
        check("จำนวน 1 · ยอด 20", r["qty"] == 1 and r["amount"] == 20, r)
        check("คชจ.ของ เกด · เงินกองกลาง", r["for_loc"] == "gbk" and r["paid_from"] == "pool", r)
    check("ไม่มีข้อความให้ใส่จำนวนก่อน", "ใส่จำนวนก่อน" not in pg.inner_text("body"))
    real = [e for e in errs if "Warning:" not in e]; check("หน้าซื้อของไม่มี error", not real, real[:5]); b.close()
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=fixed&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.set_viewport_size({"width": 1100, "height": 900}); pg.wait_for_selector("text=คชจ.คงที่ เดือน"); pg.wait_for_timeout(500)
    pg.locator("table.fxt button.fxtog", has_text="ภาษี / ค่าธรรมเนียม").click(); pg.wait_for_timeout(200)   # 22 ธ.ค. 2569: ยุบเป็นแถวเดียว เริ่มแบบซ่อน
    body = pg.inner_text("body")
    check("มีหัวข้อ ภาษี / ค่าธรรมเนียม", "ภาษี / ค่าธรรมเนียม" in body)
    for t in ["ภาษีสรรพสามิต", "ภาษีป้าย", "ภาษีที่ดินและสิ่งปลูกสร้าง", "ค่าต่อใบอนุญาต (อย. ฯลฯ)", "ค่าประกันสังคม", "ค่าปรับ"]:
        check("มีแถว " + t, t in body)
    names = pg.locator("table.fxt tbody th").all_inner_texts(); names = [n.lstrip("▾▸ \n").strip() for n in names]
    i = names.index("ภาษี / ค่าธรรมเนียม") if "ภาษี / ค่าธรรมเนียม" in names else -1
    check("หัวข้ออยู่ก่อนภาษีสรรพสามิต หลังค่าทำบัญชี", i > 0 and names[i - 1] == "ค่าทำบัญชี" and names[i + 1] == "ภาษีสรรพสามิต", names)
    cell = pg.locator("table.fxt tr", has_text="ภาษีป้าย").locator("input.num").first
    cell.fill("1200"); cell.blur(); pg.wait_for_timeout(600)
    ins = [l for l in pg.evaluate("window.__log") if l["op"] == "insert" and l["table"] == "monthly_expenses"]
    check("กรอกภาษีป้าย ร้านลาบ → บัญชี 6371-LS", bool(ins) and ins[0]["rows"][0]["account_code"] == "6371-LS" and ins[0]["rows"][0]["amount"] == 1200, ins)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(400)
    check("มือถือ: มีหัวข้อ", pg.locator("div.fxtax").count() == 1)
    real = [e for e in errs if "Warning:" not in e and "rpc" not in e]; check("หน้า คชจ.คงที่ ไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
