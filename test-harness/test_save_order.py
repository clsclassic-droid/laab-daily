# ทดสอบ (25 ธ.ค. 2569 บอสหนึ่ง "ก"): บันทึกตามลำดับแม้เน็ตสะดุด (ตัวแรกช้ากว่าตัวหลัง) · ลบช่องเงินต้นวันให้ว่าง = 0 · ร้านลาบ/ก๋วยเตี๋ยว
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"; P = "2026-12-11"
def seed(ent, today=None):
    cc = [{"id": "c0", "entity": ent, "count_date": P, "opening_cash": 0, "counted_cash": 8828, "is_locked": True, "is_closed": True}]
    if today: cc.append({"id": "c1", "entity": ent, "count_date": D, "counted_cash": None, "is_locked": False, "is_closed": False, **today})
    return {"employees": [], "staff_attendance": [], "staff_wage_payments": [], "staff_advances": [], "payroll_months": [], "journal_entries": [], "journal_lines": [], "cash_counts": cc,
            "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "settings": [{"entity": ent, "grab_commission_pct": 30}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
# ตัวแรกช้าสุด (ถ้าส่งพร้อมกัน เลขแรกจะถึงหลังสุด) · opening_cash ห้าม null เหมือนฐานจริง
NET = """window.__n=0;window.__delay=(op,t)=>op==='upsert'&&['cash_counts','daily_sales'].includes(t)?Math.max(40,700-150*window.__n++):0;
window.__fail=(op,t,p)=>op==='upsert'&&t==='cash_counts'&&'opening_cash' in p&&p.opening_cash===null?'null value in column "opening_cash"':'';null"""
cc = lambda pg: [c for c in pg.evaluate("window.__db.cash_counts") if c["count_date"] == D][0]
def typ(pg, sel, v): pg.locator(sel).click(); pg.locator(sel).press("Control+a"); pg.keyboard.type(v, delay=30)
with sync_playwright() as p:
    for ent, u in (("LS", "laab"), ("NS", "ns")):
        t = ent + ": "; url = "/test-harness/%s.html?d=" % u + D
        b, pg, errs = open_page(p, seed(ent, {"opening_cash": 6}), {}, url, "/tmp/th/laab.js", "**/__laab.js*")
        pg.wait_for_selector("#c-open", timeout=15000); pg.wait_for_timeout(600); pg.evaluate(NET)
        typ(pg, "#r-cash", "6500"); pg.locator("#c-open").click(); pg.wait_for_timeout(3000)
        s = [x for x in pg.evaluate("window.__db.daily_sales") if x["channel"] == "cash"]
        check(t + "ขายเงินสดพิมพ์ 6500 เน็ตสะดุด → ในระบบ 6500", len(s) == 1 and s[0]["amount"] == 6500, s)
        pg.evaluate("window.__n=0;null"); typ(pg, "#c-out", "4535"); typ(pg, "#c-bankwd", "120"); pg.wait_for_timeout(3000)
        check(t + "เงินออก + ถอนธนาคาร พิมพ์ต่อกัน ครบทั้งสองช่อง", (cc(pg)["cash_out"], cc(pg)["bank_withdraw"]) == (4535, 120), cc(pg))
        # ลบเงินต้นวันให้ว่าง
        pg.locator("#c-open").click(); pg.locator("#c-open").press("Control+a"); pg.keyboard.press("Backspace"); pg.wait_for_timeout(100)
        check(t + "ลบเงินต้นวัน ช่องว่างจริง ไม่ดึงยอดวันก่อนมาใส่", pg.locator("#c-open").input_value() == "", pg.locator("#c-open").input_value())
        pg.locator("#r-cash").click(); pg.wait_for_timeout(1500)
        check(t + "ลบเงินต้นวัน → ในระบบ 0 (เดิมค้าง 6)", cc(pg)["opening_cash"] == 0, cc(pg)["opening_cash"])
        check(t + "ไม่มีข้อความบันทึกไม่สำเร็จ", "ไม่สำเร็จ" not in pg.locator("body").inner_text())
        pg.evaluate("window.__n=0;null"); typ(pg, "#c-open", "350"); pg.wait_for_timeout(2500)
        check(t + "พิมพ์เงินต้นวันใหม่ 350", cc(pg)["opening_cash"] == 350, cc(pg)["opening_cash"])
        # นับเงินจริง → ล็อก (ลำดับ: เลขครบก่อน แล้วล็อก)
        pg.evaluate("window.__n=0;null"); typ(pg, "#c-count", "2435"); pg.locator("#c-count").press("Tab"); pg.wait_for_timeout(3500)
        check(t + "นับเงินจริง 2435 + ล็อก", (cc(pg)["counted_cash"], cc(pg)["is_locked"]) == (2435, True), cc(pg))
        check(t + "ไม่มี error", not [e for e in errs if "ERR_FAILED" not in e], errs[:2]); b.close()
        # สลับแอประหว่างรอคิว: ค่าล่าสุดถูกส่งออกทันที
        b, pg, errs = open_page(p, seed(ent, {"opening_cash": 0}), {}, url, "/tmp/th/laab.js", "**/__laab.js*")
        pg.wait_for_selector("#c-open", timeout=15000); pg.wait_for_timeout(600)
        pg.evaluate("window.__out=[];window.__delay=(op,t,p)=>{if(op==='upsert'&&t==='daily_sales'){window.__out.push(p.amount);return 5000}return 0};null")
        typ(pg, "#r-cash", "987"); n0 = pg.evaluate("window.__out"); pg.evaluate("window.dispatchEvent(new Event('pagehide'));null"); pg.wait_for_timeout(100)
        check(t + "ปิดหน้าระหว่างรอคิว ค่าล่าสุดส่งออกทันที", n0 == [9] and pg.evaluate("window.__out") == [9, 987], (n0, pg.evaluate("window.__out"))); b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
