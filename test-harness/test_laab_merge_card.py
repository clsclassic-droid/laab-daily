# ทดสอบ (17 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): หน้าร้านลาบ ตั้งแต่ 1 ธ.ค. ยุบ 2 การ์ด (ซื้อของ + จากคลังกลาง) เหลือการ์ดเดียว
#  · บน "กรอกที่ร้าน" เฉพาะหมวดที่ยังกรอกได้ (18 ธ.ค.: ค่าแรง ข้าวพนักงาน · ก๋วยเตี๋ยวมีลูกชิ้น Grab) ไม่มีหมวดซื้อของที่ล็อก · ไม่มีปุ่ม คืนราคา/ล้างจำนวน/ค้นหา
#  · ล่าง "จากคลังกลาง" ยุบเป็นกลุ่ม แตะแล้วกาง บอกจ่ายสด/กองกลาง · ไม่มีการ์ด "จากหน้าซื้อของ / คลังกลาง" แยก · รวมจ่ายเท่าเดิม
#  · วันก่อน 1 ธ.ค. หน้าตาเดิม
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def je(i, d, st, desc, lines): return {"id": i, "entity": "LS", "entry_date": d, "voucher_no": "V" + i, "description": desc, "source_type": st, "source_id": None,
                                       "journal_lines": [{"account_code": a, "debit": dr, "credit": cr} for a, dr, cr in lines]}
def seed(d):
    return {"staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "journal_lines": [], "employees": [], "payroll_months": [],
            "cash_counts": [], "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "LS", "grab_commission_pct": 30}],
            "journal_entries": [je("1", d, "wh_purchase", "ซื้อ เบียร์ช้าง 2 ลัง", [("5060-LS", 1240, 0), ("3010-LS", 0, 1240)]),
                                je("2", d, "wh_purchase", "ซื้อ น้ำแข็ง 10 ถุง", [("5070-LS", 200, 0), ("1010-LS", 0, 200)]),
                                je("3", d, "wh_draw", "เบิกจากคลังกลาง ค่าแก๊ส 1 ถัง", [("6140-LS", 500, 0), ("1050-LS", 0, 500)])]}
def card(pg): return pg.locator(".card", has=pg.locator(".grand", has_text="รวมจ่าย")).first
with sync_playwright() as p:
    D = "2026-12-10"
    b, pg, errs = open_page(p, seed(D), {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("text=รวมจ่าย", timeout=15000); pg.wait_for_timeout(600)
    c = card(pg); t = c.inner_text()
    check("หัวการ์ด 'รายจ่ายวันนี้' + ยอดรวม", "รายจ่ายวันนี้" in t and "ซื้อของและรายจ่ายวันนี้" not in t and "1,940" in c.locator(".eyebrow").first.inner_text(), c.locator(".eyebrow").first.inner_text())
    check("ไม่มีปุ่ม คืนราคา/ล้างจำนวน/ค้นหา", c.locator("text=คืนราคาครั้งก่อน").count() == 0 and c.locator("text=ล้างจำนวน").count() == 0 and c.locator("input.search").count() == 0)
    heads = [x.inner_text() for x in c.locator(".boxhead b").all()]
    check("หัวข้อ = กรอกที่ร้าน + จากคลังกลาง", heads == ["กรอกที่ร้าน", "จากคลังกลาง"], heads)
    shop = [x.inner_text() for x in c.locator(".cgroup .cname").all()]
    # 18 ธ.ค. 2569: น้ำมัน/แก๊ส/เช่าอุปกรณ์/เบ็ดเตล็ด ย้ายไปลงที่คลังกลางที่เดียว → กรอกที่ร้านเหลือ ค่าแรง + ข้าวพนักงาน
    # 18 ธ.ค. เย็น: ค่าข้าวพนักงานก็ย้ายไปคลังกลาง → กรอกที่ร้านเหลือค่าแรงอย่างเดียว
    check("กรอกที่ร้าน = ค่าแรงคนงาน เท่านั้น", shop[:1] == ["ค่าแรงคนงาน"], shop)
    check("ไม่มีหมวด ข้าวพนักงาน/น้ำมัน/แก๊ส/เช่าอุปกรณ์/เบ็ดเตล็ด", not any(x in shop for x in ["ค่าข้าวพนักงาน", "ค่าน้ำมัน/ขนส่ง", "ค่าแก๊ส", "ค่าเช่าอุปกรณ์/เต็น", "ค่าใช้จ่ายเบ็ดเตล็ด"]) and len(shop) == 4, shop)
    check("จากคลังกลาง 3 กลุ่ม (แก๊สอยู่ใน เบิกจากคลังกลาง)", shop[1:] == ["เบิกจากคลังกลาง", "ค่าเครื่องดื่มแอลกอฮอล์", "ค่าน้ำแข็ง"], shop)
    check("ไม่โชว์ยอดคลังซ้ำในหมวดหน้าร้าน", c.locator(".whtag").count() == 0)
    check("ไม่มีปุ่ม เจ้าหนี้ ที่แถบเมนู", pg.locator("button.navb", has_text="เจ้าหนี้").count() == 0, [x.inner_text() for x in pg.locator("button.navb").all()])
    wh = c.locator(".cgroup", has=pg.locator(".cname", has_text="ค่าน้ำแข็ง")).first
    check("กลุ่มคลังกลางยุบไว้ก่อน", c.locator(".whrow").count() == 0)
    wh.locator(".chead").click(); pg.wait_for_timeout(200)
    rows = [x.inner_text() for x in c.locator(".whrow").all()]
    check("แตะแล้วกาง: น้ำแข็ง · จ่ายสด 200", len(rows) == 1 and "น้ำแข็ง" in rows[0] and "จ่ายสด" in rows[0] and "200" in rows[0], rows)
    check("มีบรรทัดเงินสดออกจากลิ้นชัก + ลิงก์คลังกลาง", "เงินสดออกจากลิ้นชัก" in c.inner_text() and c.locator("a", has_text="ไปหน้าคลังกลาง").count() == 1)
    check("ไม่มีการ์ด 'จากหน้าซื้อของ / คลังกลาง' แยก", pg.locator("text=จากหน้าซื้อของ / คลังกลาง").count() == 0)
    check("รวมจ่าย 1,940", "1,940" in c.locator(".grand").inner_text(), c.locator(".grand").inner_text())
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (ธ.ค.)", not real, real[:5]); b.close()
    D = "2026-11-20"
    b, pg, errs = open_page(p, seed(D), {}, "/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("text=รวมจ่าย", timeout=15000); pg.wait_for_timeout(600)
    c = card(pg)
    check("ก่อน 1 ธ.ค. หน้าตาเดิม (หัวการ์ด + ปุ่มคืนราคา + การ์ดคลังแยก)", "ซื้อของและรายจ่ายวันนี้" in c.inner_text() and c.locator("text=คืนราคาครั้งก่อน").count() == 1
          and pg.locator("text=จากหน้าซื้อของ / คลังกลาง").count() == 1, c.locator(".eyebrow").first.inner_text())
    old = [x.inner_text() for x in c.locator(".cgroup .cname").all()]
    check("ก่อน 1 ธ.ค. ยังมีหมวด น้ำมัน/แก๊ส/เช่าอุปกรณ์/เบ็ดเตล็ด กรอกได้", all(x in old for x in ["ค่าข้าวพนักงาน", "ค่าน้ำมัน/ขนส่ง", "ค่าแก๊ส", "ค่าเช่าอุปกรณ์/เต็น", "ค่าใช้จ่ายเบ็ดเตล็ด"]), old)
    check("ไม่มีปุ่ม เจ้าหนี้ (พ.ย.)", pg.locator("button.navb", has_text="เจ้าหนี้").count() == 0)
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error (พ.ย.)", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
