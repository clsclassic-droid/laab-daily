# ทดสอบ: ลงบัญชีอัตโนมัติไม่ทิ้งใบค้าง (14 ธ.ค. 2569 — ต้นเหตุใบ RJ-691212-A ร้านก๋วยเตี๋ยว)
# 1) เปิดวัน (ตั้งแต่ 1 ธ.ค. 2569) ที่ใบในฐานข้อมูลไม่ตรงหน้าจอ → ลงใหม่ให้เอง (ใบค้างหาย)
# 2) วันก่อน 1 ธ.ค. 2569 (ข้อมูลนำเข้าเก่า) → ไม่แตะ
# 3) แก้ยอดแล้วกดเปลี่ยนวันก่อนครบ 2 วินาที → ยังลงบัญชีให้ครบ
# 4) เปิดวันที่ใบตรงอยู่แล้ว → ไม่เขียนซ้ำ
from playwright.sync_api import sync_playwright
from common import *
D12, D13, OLD = "2026-12-12", "2026-12-13", "2026-11-20"
def je(i, d, no): return {"id": i, "entity": "NS", "entry_date": d, "voucher_no": no, "description": "บันทึกรายได้ประจำวัน", "source_type": "sales"}
def jl(i, e, c, dr, cr): return {"id": i, "entry_id": e, "account_code": c, "debit": dr, "credit": cr}
seed = {"employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "payroll_months": [],
  "journal_entries": [je("e12", D12, "RJ-691212-A"), je("eold", OLD, "RJ-691120-A")],
  "journal_lines": [jl("l1", "e12", "1010-NS", 8170, 0), jl("l2", "e12", "4010-NS", 0, 8170),
                    jl("l3", "eold", "1010-NS", 500, 0), jl("l4", "eold", "4010-NS", 0, 500)],
  "cash_counts": [{"id": "c12", "entity": "NS", "count_date": D12, "opening_cash": 0, "is_closed": True, "is_locked": False}],
  "daily_sales": [{"id": "s12", "entity": "NS", "sale_date": D12, "channel": "cash", "amount": 0}],
  "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": "NS", "grab_commission_pct": 30}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def vouchers(pg, d):
    db = pg.evaluate("window.__db")
    out = {}
    for e in db["journal_entries"]:
        if e["entity"] == "NS" and e["entry_date"] == d:
            out[e["voucher_no"]] = sorted((l["account_code"], l["debit"], l["credit"]) for l in db["journal_lines"] if l["entry_id"] == e["id"])
    return out
def je_writes(pg): return sum(1 for x in pg.evaluate("window.__log") if x["table"] == "journal_entries" and x["op"] in ("insert", "delete"))
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/test-harness/ns.html?d=" + D12, "/tmp/th/laab.js", "**/__laab.js*")
    pg.wait_for_selector("#r-cash", timeout=15000); pg.wait_for_timeout(3500)
    check("1) วัน 12 ใบ RJ-691212-A ที่ค้าง (ยอดขาย 0) ถูกลบเอง", vouchers(pg, D12) == {}, vouchers(pg, D12))
    cc = [c for c in pg.evaluate("window.__db")["cash_counts"] if c["count_date"] == D12][0]
    check("1) วัน 12 สถานะปิดยอดกลับเป็น false", cc["is_closed"] is False, cc)
    check("2) วันนำเข้าเก่า (20 พ.ย.) ไม่ถูกแตะ", "RJ-691120-A" in vouchers(pg, OLD))
    # 3) ไปวันที่ 13 → พิมพ์เงินสด 1000 → เปลี่ยนวันทันที (ไม่ถึง 2 วินาที)
    pg.locator("button[aria-label='วันถัดไป']").click(); pg.wait_for_timeout(1500)
    pg.locator("#r-cash").fill("1000"); pg.wait_for_timeout(300)
    pg.locator("button[aria-label='วันก่อนหน้า']").click()
    pg.wait_for_timeout(3500)
    v13 = vouchers(pg, D13)
    check("3) เปลี่ยนวันก่อนครบ 2 วินาที → วัน 13 ยังลงใบ RJ-691213-A 1,000", v13.get("RJ-691213-A") == [("1010-NS", 1000, 0), ("4010-NS", 0, 1000)], v13)
    check("3) กลับมาวัน 12 ไม่มีใบโผล่", vouchers(pg, D12) == {}, vouchers(pg, D12))
    # 4) กลับไปวัน 13 (ใบตรงแล้ว) → ไม่เขียนใบซ้ำ
    n0 = je_writes(pg)
    pg.locator("button[aria-label='วันถัดไป']").click(); pg.wait_for_timeout(3500)
    check("4) เปิดวันที่ใบตรงอยู่แล้ว → ไม่ลบ/เขียนใบซ้ำ", je_writes(pg) == n0, je_writes(pg) - n0)
    check("4) หน้าจอขึ้น ลงบัญชีแล้ว", "ลงบัญชีแล้ว" in pg.inner_text(".poststat"), pg.inner_text(".poststat"))
    # 3b) ปิดหน้า (pagehide) ก่อนครบ 2 วินาที → ยังลงบัญชี
    pg.locator("#r-cash").click(); pg.locator("#r-cash").fill("1500"); pg.wait_for_timeout(300)
    pg.evaluate("window.dispatchEvent(new Event('pagehide'))"); pg.wait_for_timeout(1000)
    check("3b) ปิดหน้าก่อนครบ 2 วินาที → ใบวัน 13 เป็น 1,500", vouchers(pg, D13).get("RJ-691213-A") == [("1010-NS", 1500, 0), ("4010-NS", 0, 1500)], vouchers(pg, D13))
    real = [e for e in errs if "Warning:" not in e]
    check("ไม่มี error ในหน้า", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
