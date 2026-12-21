# ทดสอบ (21 ธ.ค. 2569 บอสหนึ่งเลือก "แบบใหม่" · DB 56): VAT ตามชื่อผู้เสียภาษี
#  · ภาพรวม: ต้นทุนรวม VAT ซื้อ · กำไรก่อนหัก VAT · VAT ต้องจ่าย (ขาย − ซื้อ) · กำไรหลังหัก VAT · รวม
#  · กล่อง ภ.พ.30: ชื่อร้านก๋วยเตี๋ยว (ก๋วยเตี๋ยว+โรงลูกชิ้น+ซัน+เกด) ยอดรวม + แถวย่อย · ชื่อร้านลาบแยก · จ่าย/ลบ = ฟังก์ชันกลุ่ม
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-21"
def st(e, o, i, ob=None, ib=None, paid=None):
    return {"entity": e, "out_month": o, "in_month": i, "out_bal": o if ob is None else ob, "in_bal": i if ib is None else ib,
            "pay_id": None, "paid": paid, "pay_date": None, "payment_method": None, "note": None, "later_paid": False}
rpc = {"wh_vat_status": [st("LS", 37920.83, 386.14), st("NS", 56837.75, 3042.52, ib=3516.48), st("FT", 6230.33, 406.31),
                         st("GBS", 4530.04, 0), st("GBK", 11437.16, 0)],
       "wh_overview": [{"entity": "LS", "sales": 541726.09, "vat_out": 37920.83, "cost": 353445.47, "expense": 91219.11, "line_count": 1},
                       {"entity": "NS", "sales": 811967.88, "vat_out": 56837.75, "cost": 327334.23, "expense": 108314.20, "line_count": 1},
                       {"entity": "FT", "sales": 321357.54, "vat_out": 6230.33, "cost": 282271.48, "expense": 47043.53, "line_count": 1}],
       "wh_overview_ic": [], "wh_vat_pay_group": [], "wh_vat_unpay_group": []}
seed = {"inv_items": [], "inv_moves": [], "inv_purchases": [], "inv_bills": [], "inv_purchase_payments": []}
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=ov&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("text=กำไรหลังหัก VAT"); pg.wait_for_timeout(500)
    tr = pg.locator("table.grid tr", has_text="ร้านก๋วยเตี๋ยว").first.inner_text()
    # ก๋วยเตี๋ยว: ขาย 868,805.63 · ต้นทุน 327,334.23+3,042.52 = 330,376.75 · ก่อน 430,114.68 · VAT 53,795.23 · หลัง 376,319.45
    check("ก๋วยเตี๋ยว ต้นทุนรวม VAT ซื้อ 330,376.75", "330,376.75" in tr, tr)
    check("ก๋วยเตี๋ยว กำไรก่อนหัก VAT 430,114.68", "430,114.68" in tr, tr)
    check("ก๋วยเตี๋ยว VAT ต้องจ่าย 53,795.23", "53,795.23" in tr, tr)
    check("ก๋วยเตี๋ยว กำไรหลังหัก VAT 376,319.45", "376,319.45" in tr, tr)
    ft = pg.locator("table.grid tr", has_text="โรงลูกชิ้น").first.inner_text()
    # FT: ขาย 327,587.87 · ต้นทุน 282,677.79 · ก่อน −2,133.45 · VAT 5,824.02 · หลัง −7,957.47
    check("โรงลูกชิ้น VAT ต้องจ่าย 5,824.02 · หลัง −7,957.47", "5,824.02" in ft and "-7,957.47" in ft, ft)
    tot = pg.locator("table.grid tfoot").first.inner_text()
    check("แถวรวม VAT ต้องจ่าย 97,153.94", "97,153.94" in tot, tot)   # 37,534.69 + 53,795.23 + 5,824.02 (ซัน/เกด ไม่มีใน overview ทดสอบ)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (ภาพรวม)", not real, real[:5]); b.close()

    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=fixed&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("#vat-card table"); pg.wait_for_timeout(400)
    card = pg.locator("#vat-card")
    head = card.locator("tr.vat-head", has_text="ชื่อร้านก๋วยเตี๋ยว").inner_text()
    # ต้องจ่ายกลุ่ม = (56,837.75−3,516.48) + (6,230.33−406.31) + 4,530.04 + 11,437.16 = 75,112.49
    check("กลุ่มชื่อร้านก๋วยเตี๋ยว ต้องจ่าย 75,112.49", "75,112.49" in head, head)
    check("กลุ่ม VAT ขายเดือนนี้ 79,035.28", "79,035.28" in head, head)
    check("มีแถวย่อย โรงลูกชิ้น ไม่รวมที่ส่งร้านในเครือ", card.locator("tr", has_text="ไม่รวมที่ส่งร้านในเครือ").count() == 1)
    check("ชื่อร้านลาบแยก ต้องจ่าย 37,534.69", "37,534.69" in card.locator("tr.vat-head", has_text="ชื่อร้านลาบ").inner_text())
    check("ปุ่มจ่าย 2 ปุ่ม (ต่อชื่อผู้เสียภาษี)", card.get_by_role("button", name="จ่าย", exact=True).count() == 2)
    card.locator("tr.vat-head", has_text="ชื่อร้านก๋วยเตี๋ยว").get_by_role("button", name="จ่าย", exact=True).click(); pg.wait_for_timeout(200)
    check("ช่องจ่ายจริงตั้งต้น = 75,112.49", "75,112.49" in card.locator("input").nth(1).input_value() or card.locator("input").nth(1).input_value() in ("75112.49",), card.locator("input").nth(1).input_value())
    check("บอกว่าเงินออกจากร้านก๋วยเตี๋ยว", card.locator("text=เงินออกจากร้านก๋วยเตี๋ยว").count() == 1)
    card.get_by_role("button", name="บันทึกจ่าย VAT").click(); pg.wait_for_timeout(500)
    calls = [l for l in pg.evaluate("window.__log") if l.get("name") == "wh_vat_pay_group"]
    check("เรียก wh_vat_pay_group NS 75,112.49", calls and calls[0]["args"]["p_ent"] == "NS" and abs(calls[0]["args"]["p_amount"] - 75112.49) < 0.005, calls)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (ภ.พ.30)", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
