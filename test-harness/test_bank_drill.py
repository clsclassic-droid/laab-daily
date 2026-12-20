# ทดสอบ (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 03:09): การ์ดยอดโอน แถวโอนจ่ายแตะกางดูรายการ + ปุ่ม "แก้" ไปหน้าคลังกลาง รายจ่าย ที่รายการนั้น
#  · หน้าร้านลาบ: แตะชื่อแถว → เห็นรายการ (ชื่อสั้น + ยอด) · ลิงก์ = wh/?tab=buy&find=<id รายการซื้อ>&d=<วันที่>
#  · หน้าคลังกลาง ?find= → กางหมวด · กางแถวสินค้า (เห็นช่องซื้อร้าน) · ไฮไลต์ · ถอด find ออกจากที่อยู่เว็บ
#  · ปุ่มกิจการที่จำไว้ไม่ตรง → เปลี่ยนเป็นทุกกิจการ
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
D = "2026-12-18"
PID = "013532f5-5d8f-4fb3-bc46-f4ff4a015a9e"
def je(i, st, desc, sid, lines): return {"id": i, "entity": "LS", "entry_date": D, "voucher_no": "V" + i, "description": desc, "source_type": st, "source_id": sid,
                                         "journal_lines": [{"account_code": a, "debit": dr, "credit": cr} for a, dr, cr in lines]}
lseed = {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [],
         "cash_counts": [], "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}],
         "journal_entries": [je("1", "wh_purchase", "ซื้อ เส้นบะหมี่ 35 กก.", PID, [("5010-LS", 1610, 0), ("1020-LS", 0, 1610)]),
                             je("2", "wh_purchase", "ซื้อ ขาตั้ง(กระดูก) 500 คู่ (พี่ผึ้ง)", "aaaaaaaa-0000-0000-0000-000000000001", [("5010-LS", 400, 0), ("1020-LS", 0, 400)]),
                             je("3", "wh_pay", "จ่ายแทน: ซื้อ ตับหมู 2 กก. (พี่ผึ้ง)", None, [("3010-LS", 180, 0), ("1020-LS", 0, 180)])]}
with sync_playwright() as p:
    b, pg, errs = open_page(p, lseed, {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#bank-pays", timeout=15000); pg.wait_for_timeout(500)
    bp = pg.locator("#bank-pays")
    check("ยังไม่กาง: ไม่มีรายการย่อย", bp.locator(".bp-list").count() == 0)
    bp.locator(".bp-toggle", has_text="ไม่ระบุร้านค้า").click(); pg.wait_for_timeout(200)
    lst = bp.locator(".bp-list")
    check("กางไม่ระบุร้านค้า → เส้นบะหมี่ 35 กก. 1,610", lst.count() == 1 and "เส้นบะหมี่ 35 กก." in lst.inner_text() and "1,610" in lst.inner_text(), lst.inner_text() if lst.count() else "")
    href = lst.locator("a.bp-edit").first.get_attribute("href") or ""
    check("ลิงก์แก้ → wh/?tab=buy&find=<id>&d=18", "wh/?tab=buy&find=" + PID in href and "d=" + D in href, href)
    bp.locator(".bp-toggle", has_text="พี่ผึ้ง").click(); pg.wait_for_timeout(200)
    t = bp.inner_text()
    check("กางพี่ผึ้ง → 2 รายการ ชื่อไม่มีวงเล็บร้าน", "ขาตั้ง(กระดูก) 500 คู่" in t and "จ่ายแทน: ซื้อ ตับหมู 2 กก." in t and "500 คู่ (พี่ผึ้ง)" not in t, t)
    hrefs = [a.get_attribute("href") for a in bp.locator("a.bp-edit").all()]
    check("จ่ายแทน (ไม่ใช่รายการซื้อ) → ลิงก์หน้ารายจ่ายเฉยๆ ไม่มี find", any(h.endswith("wh/?tab=buy&d=" + D) for h in hrefs), hrefs)
    bp.locator(".bp-toggle", has_text="ไม่ระบุร้านค้า").click(); pg.wait_for_timeout(200)
    check("แตะซ้ำ → พับ", "เส้นบะหมี่" not in bp.inner_text())
    real = [e for e in errs if "Warning:" not in e]; check("หน้าร้าน ไม่มี error", not real, real[:5])
    b.close()

    wseed = {"inv_items": [{"id": "i1", "name": "เส้นบะหมี่", "category": "ค่าเส้น", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ns", "def_paid_from": "transfer", "sort_order": 1},
                           {"id": "i2", "name": "ผักชี", "category": "ค่าผัก", "unit": "กก.", "is_active": True, "tier": 1, "def_for_loc": "ls", "def_paid_from": "pool", "sort_order": 2}],
             "inv_categories": [{"id": "c1", "name": "ค่าเส้น", "group_id": "g1", "sort_order": 1, "is_active": True}, {"id": "c2", "name": "ค่าผัก", "group_id": "g1", "sort_order": 2, "is_active": True}],
             "inv_cat_groups": [{"id": "g1", "name": "วัตถุดิบ", "sort_order": 1, "is_active": True, "home_only": False}], "stores": [],
             "inv_purchases": [{"id": PID, "purchase_date": D, "item_id": "i1", "qty": 35, "unit_price": 46, "amount": 1610, "for_loc": "ns", "paid_from": "transfer", "paid_entity": "NS", "vendor_name": None, "created_at": "2026-12-18T10:00:00Z"}]}
    b, pg, errs = open_page(p, wseed, {}, "/wh/index.html?tab=buy&find=" + PID + "&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.add_init_script("try{localStorage.setItem('wh-biz','ls')}catch(e){}")
    pg.reload(); pg.wait_for_selector(".qct"); pg.wait_for_timeout(900)
    row = pg.locator("#qi-i1")
    check("หน้าคลังกลาง: หมวดค่าเส้นกางเอง แถวเส้นบะหมี่อยู่", row.count() == 1, pg.inner_text("body")[:300])
    check("แถวกาง (มีช่องซื้อร้าน)", row.count() == 1 and row.locator(".qopt").count() == 1 and "ซื้อร้าน" in row.inner_text())
    check("ไฮไลต์แถว", row.count() == 1 and "background" in (row.get_attribute("style") or ""), row.get_attribute("style") if row.count() else "")
    check("ปุ่มกิจการเดิม ร้านลาบ → ทุกกิจการ", pg.locator(".biz button.on").inner_text().strip() == "ทุกกิจการ", pg.locator(".biz button.on").inner_text())
    check("ถอด find ออกจากที่อยู่เว็บ", "find=" not in pg.url, pg.url)
    real = [e for e in errs if "Warning:" not in e]; check("หน้าคลังกลาง ไม่มี error", not real, real[:5])
    b.close()
print("FAILS:", fails) if fails else print("ALL PASS")
if fails: raise SystemExit(1)
