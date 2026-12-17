# ทดสอบ (17 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): ปุ่ม "สำรองข้อมูล" หารายชื่อตารางเองจาก rpc backup_table_list (sql 42)
#  · โหมดอัตโนมัติ: ตารางใหม่ที่ไม่อยู่ในรายชื่อฝัง (new_future_table) ติดไปในไฟล์ · ดึงครบทุกแถว (เกิน 1,000 แถว) · ไฟล์มีทุกตาราง
#  · rpc ใช้ไม่ได้/ว่าง: ใช้รายชื่อฝัง (ครบ 9 ตารางที่เคยขาด) + ขึ้นเตือน "อาจไม่ครบ"
import json
from playwright.sync_api import sync_playwright
from common import *
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
seed = {"journal_lines": [{"id": "L%05d" % i, "debit": 1} for i in range(2350)],
        "new_future_table": [{"id": "n1"}, {"id": "n2"}, {"id": "n3"}],
        "shop_counts": [{"id": "s1", "qty": 5}], "backup_summary": []}
AUTO = {"backup_table_list": [{"name": "journal_lines", "pk": "id"}, {"name": "new_future_table", "pk": "id"},
                              {"name": "shop_counts", "pk": "id"}, {"name": "inv_ic_accounts", "pk": "entity,counterparty"}]}
def run(p, rpc):
    b, pg, errs = open_page(p, seed, rpc, "/backup/index.html", "/tmp/th/backup.js", "**/backup/app.js*")
    pg.wait_for_function("document.querySelector('#mode') && !document.querySelector('#mode').textContent.includes('กำลังหา')", timeout=15000)
    mode = pg.inner_text("#mode")
    with pg.expect_download(timeout=30000) as dl:
        pg.click("#go")
    path = dl.value.path(); data = json.load(open(path, encoding="utf-8"))
    return b, pg, errs, mode, data
with sync_playwright() as p:
    b, pg, errs, mode, data = run(p, AUTO)
    check("อัตโนมัติ: บอกจำนวนตารางที่พบ 4", "พบ 4 ตาราง" in mode and "อัตโนมัติ" in mode, mode)
    check("ไฟล์มีครบ 4 ตาราง รวมตารางใหม่", sorted(data["data"].keys()) == ["inv_ic_accounts", "journal_lines", "new_future_table", "shop_counts"] and data["tables"] == 4, list(data["data"].keys()))
    check("ตารางใหม่ 3 แถว", data["data"]["new_future_table"]["count"] == 3)
    check("journal_lines 2,350 แถว (ดึงเกิน 1,000)", data["data"]["journal_lines"]["count"] == 2350 and len(data["data"]["journal_lines"]["rows"]) == 2350)
    check("pk หลายคอลัมน์ส่งต่อ", data["data"]["inv_ic_accounts"]["pk"] == "entity,counterparty")
    res = pg.inner_text("#result")
    check("ข้อความครบทุกตาราง ไม่มีคำเตือน", "ครบทุกตาราง 4 ตาราง" in res and "อาจไม่ครบ" not in res, res)
    real = [e for e in errs if "Warning:" not in e]; check("อัตโนมัติไม่มี error", not real, real[:5]); b.close()
    # rpc ว่าง/ใช้ไม่ได้ → รายชื่อฝัง + เตือน
    b, pg, errs, mode, data = run(p, {})
    names = set(data["data"].keys())
    need = {"fixed_subs", "fixed_sub_amounts", "home_fixed", "vat_payments", "inv_cat_groups", "inv_ic_accounts", "inv_ic_payments", "inv_makes", "shop_counts"}
    check("สำรอง: เตือนหาอัตโนมัติไม่ได้", "หารายชื่อตารางอัตโนมัติไม่ได้" in mode, mode)
    check("สำรอง: รายชื่อฝังมี 9 ตารางที่เคยขาด (55 ตาราง)", need <= names and len(names) == 55, (len(names), need - names))
    check("สำรอง: ไม่มีตารางใหม่ (ไม่รู้จัก)", "new_future_table" not in names)
    check("สำรอง: ผลลัพธ์บอกอาจไม่ครบ", "อาจไม่ครบ" in pg.inner_text("#result"))
    b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
